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

const RICH_CAPTION_MARKDOWN = [
  'Registro **nautico** com *luz baixa*, [Carta do cais](https://example.com/cais), ==marco visual== e `crop()`.',
  '',
  '- Trapiche norte',
  '- Ancoradouro sul',
  '',
  '> Nota de campo preservada em legenda rica.',
].join('\n');

const LONG_CAPTION_MARKDOWN = [
  'Primeiro paragrafo extenso para validar o limite automatico de 144 px na previa do cartao de imagem sem cortar o arquivo original nem alterar a altura da foto.',
  '',
  'Segundo paragrafo com **enfase visual** e [referencia externa](https://example.com/porto) descrevendo as condicoes de mare, vento e visibilidade no cais.',
  '',
  '- Ponto de observacao 1 com detalhes tecnicos de enquadramento e iluminacao.',
  '- Ponto de observacao 2 com anotacoes de proporcao e margem lateral.',
  '- Ponto de observacao 3 com registro de continuidade para leitura expandida.',
  '- Ponto de observacao 4 garantindo altura real bem acima de 144 px no canvas.',
  '',
  '> Citacao final longa para assegurar que a expansao temporaria e a fixacao por alfinete exibam diferenca mensuravel de altura em relacao a previa.',
].join('\n');

type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type CropRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type ExportedImageNode = {
  id: string;
  type: string;
  data?: {
    title?: string;
    description?: string;
    caption?: {
      type?: string;
      content?: unknown[];
    };
    textExpanded?: boolean;
    crop?: CropRect;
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

test.use({ actionTimeout: 6_000 });

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    // O perfil de teste bloqueia scripts externos injetados pelo antivírus do host.
    if (
      msg.text().includes('net::ERR_FAILED') &&
      /^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)
    ) {
      return;
    }
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()} ${msg.location().url}`);
    }
  });
  return errors;
}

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

function mediaFrameOf(card: Locator): Locator {
  return card.locator('.nexora-image-media, .media-frame').first();
}

function detailsAreaOf(card: Locator): Locator {
  return card.locator('.nexora-image-details, .media-details').first();
}

function pinExpandedButton(card: Locator): Locator {
  return card
    .getByRole('button', { name: /Manter texto expandido|Voltar à altura automática/i })
    .first();
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('O elemento não está visível ou não possui caixa delimitadora.');
  }
  return box;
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
  await expect(card).toBeVisible();
  const media = mediaFrameOf(card);
  const mediaBox = await boxOf(media);
  await media.click({
    position: {
      x: Math.min(48, Math.max(12, mediaBox.width / 2)),
      y: Math.min(48, Math.max(12, mediaBox.height / 2)),
    },
  });
  await expect(card).toHaveAttribute('data-selected', 'true');
  const bar = card.getByTestId('contextual-bar');
  await expect(bar).toBeVisible();
  return bar;
}

async function deselectCanvas(page: Page, point = { x: 40, y: 110 }) {
  await page.locator('.react-flow__pane').click({ position: point });
}

async function expectImageBytesRendered(container: Locator) {
  const img = container.locator('img').first();
  await expect(img).toBeVisible({ timeout: 10_000 });
  await expect
    .poll(() =>
      img.evaluate((el) =>
        el instanceof HTMLImageElement && el.complete ? el.naturalWidth : 0,
      ),
    )
    .toBeGreaterThan(0);
}

async function ensureDetailsVisible(card: Locator): Promise<Locator> {
  const bar = await selectImageCard(card);
  const isVisible = (await card.getAttribute('data-details')) === 'true';
  if (!isVisible) {
    await bar.getByRole('button', { name: /Mostrar detalhes|Adicionar detalhes/i }).click();
    await expect(card).toHaveAttribute('data-details', 'true');
  }
  return bar;
}

async function editImageRichCaption(
  page: Page,
  card: Locator,
  options: { title: string; markdown: string },
) {
  await ensureDetailsVisible(card);
  await card.locator('.nexora-image-details-content').dblclick();

  const editor = card.locator('.nexora-image-editor');
  await expect(editor).toBeVisible();

  const titleInput = editor.getByRole('textbox', { name: 'Título da imagem' });
  await expect(titleInput).toBeVisible();
  await titleInput.fill(options.title);

  await editor.locator('.ProseMirror').click();
  await editor.getByRole('button', { name: 'Mais', exact: true }).click();
  await editor.getByRole('button', { name: 'Markdown', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Markdown', exact: true }).fill(options.markdown);
  await editor.getByRole('button', { name: 'Aplicar Markdown', exact: true }).click();
  await expect(editor.locator('.ProseMirror')).toBeVisible();
  await page.keyboard.press('Control+Enter');
  await expect(editor).toHaveCount(0);
}

async function openCropDialog(page: Page, card: Locator): Promise<Locator> {
  const bar = await selectImageCard(card);
  const cropBtn = bar.getByRole('button', { name: 'Recortar', exact: true });
  await expect(cropBtn).toBeVisible();
  await expect(cropBtn).toBeEnabled();
  await cropBtn.click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expectImageBytesRendered(dialog);
  return dialog;
}

function cropStageOf(dialog: Locator): Locator {
  return dialog
    .locator('[data-testid="image-crop-stage"], .nx-image-crop-stage, .nexora-crop-stage, .crop-stage')
    .first();
}

function cropBoxOf(dialog: Locator): Locator {
  return dialog
    .locator('[data-testid="image-crop-box"], .nx-image-crop-box, .nexora-crop-box, .crop-box')
    .first();
}

function cropHandleOf(
  dialog: Locator,
  direction: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w',
): Locator {
  return dialog
    .locator(
      `[data-testid="crop-handle-${direction}"], [data-handle="${direction}"], [data-crop-handle="${direction}"]`,
    )
    .first();
}

async function drawCropFraction(
  page: Page,
  dialog: Locator,
  rect: { x: number; y: number; width: number; height: number },
) {
  const stage = cropStageOf(dialog);
  const img = stage.locator('img').first();
  const imgBox = await boxOf(img);

  const startX = imgBox.x + imgBox.width * rect.x;
  const startY = imgBox.y + imgBox.height * rect.y;
  const endX = imgBox.x + imgBox.width * (rect.x + rect.width);
  const endY = imgBox.y + imgBox.height * (rect.y + rect.height);

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 8 });
  await page.mouse.up();
}

async function mediaAspectRatio(card: Locator): Promise<number> {
  const box = await boxOf(mediaFrameOf(card));
  return box.width / box.height;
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

function countBackupAssets(images: PortableBackup['images']): number {
  if (!images) return 0;
  return Array.isArray(images) ? images.length : Object.keys(images).length;
}

test.describe('C4 · M14 — Composição do cartão detalhado, estreitamento e recolhimento', () => {
  test('exibe imagem de ponta a ponta no topo com detalhes abaixo sem sobreposição, recalcula ao estreitar e preserva dados ao recolher', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    const photoBytes = await readFile(TEST_IMAGE_PATH);

    await startProject(page, 'Projeto C4 M14', 'Composição');
    await triggerImageUpload(
      page,
      { x: 340, y: 200 },
      { name: 'cais-velho.jpg', mimeType: 'image/jpeg', buffer: photoBytes },
    );

    const card = imageCards(page).first();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
    await expectImageBytesRendered(card);

    const naturalRatio = await card.locator('img').first().evaluate((el) => {
      const image = el as HTMLImageElement;
      return image.naturalWidth / image.naturalHeight;
    });

    await editImageRichCaption(page, card, {
      title: 'Cais detalhado',
      markdown: 'Texto de apoio abaixo da foto para testar composicao, recuo e estreitamento.',
    });

    await deselectCanvas(page);

    // Verifica imagem de ponta a ponta no topo, proporção preservada e detalhes abaixo sem sobreposição.
    const cardBox = await boxOf(card);
    const mediaBox = await boxOf(mediaFrameOf(card));
    const detailsBox = await boxOf(detailsAreaOf(card));

    expect(Math.abs(mediaBox.x - cardBox.x)).toBeLessThanOrEqual(3);
    expect(Math.abs(mediaBox.x + mediaBox.width - (cardBox.x + cardBox.width))).toBeLessThanOrEqual(3);
    expect(Math.abs(mediaBox.y - cardBox.y)).toBeLessThanOrEqual(3);
    expect(Math.abs(mediaBox.width / mediaBox.height - naturalRatio)).toBeLessThanOrEqual(0.1);
    expect(detailsBox.y).toBeGreaterThanOrEqual(mediaBox.y + mediaBox.height - 2);

    // Conecta a uma forma vizinha e estreita o cartão pela alça lateral para validar recálculo de altura e relação.
    await canvasToolbar(page).getByRole('button', { name: 'Forma', exact: true }).click();
    await page.getByTestId('shape-picker-rectangle').or(page.getByRole('button', { name: 'Retângulo' })).first().click();
    await page.getByTestId('shape-tool-overlay').click({ position: { x: 760, y: 240 } });

    const shapeCard = page.locator('.nexora-shape-card').first();
    await expect(shapeCard).toBeVisible();

    const imageId = (await card.getAttribute('data-testid'))!.replace(/^node-/, '');
    const shapeId = (await shapeCard.getAttribute('data-testid'))!.replace(/^node-/, '');

    await canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true }).click();
    await page.locator(`.react-flow__node[data-id="${imageId}"] .react-flow__handle[data-handleid="right"]`).click({ force: true });
    await page.locator(`.react-flow__node[data-id="${shapeId}"] .react-flow__handle[data-handleid="left"]`).click({ force: true });
    await expect(page.locator('.react-flow__edge')).toHaveCount(1);

    await selectImageCard(card);
    const eastHandle = card.getByTestId('resize-e');
    const handleBox = await boxOf(eastHandle);
    const widthBefore = cardBox.width;
    const mediaHeightBefore = mediaBox.height;

    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(handleBox.x + handleBox.width / 2 - 90, handleBox.y + handleBox.height / 2, {
      steps: 8,
    });
    await page.mouse.up();

    await expect
      .poll(async () => {
        const nextCard = await boxOf(card);
        const nextMedia = await boxOf(mediaFrameOf(card));
        return {
          narrower: nextCard.width < widthBefore - 40,
          mediaShrank: nextMedia.height < mediaHeightBefore - 15,
          ratioDiff: Math.abs(nextMedia.width / nextMedia.height - naturalRatio),
        };
      })
      .toEqual({ narrower: true, mediaShrank: true, ratioDiff: expect.any(Number) });

    const narrowedMedia = await boxOf(mediaFrameOf(card));
    const narrowedDetails = await boxOf(detailsAreaOf(card));
    expect(Math.abs(narrowedMedia.width / narrowedMedia.height - naturalRatio)).toBeLessThanOrEqual(0.12);
    expect(narrowedDetails.y).toBeGreaterThanOrEqual(narrowedMedia.y + narrowedMedia.height - 2);
    await expect(page.locator('.react-flow__edge')).toHaveCount(1);

    // Recolher detalhes oculta texto preservando o arquivo e o conteúdo ao reabrir e após recarga.
    const bar = await selectImageCard(card);
    await bar.getByRole('button', { name: /Recolher detalhes|Ocultar detalhes/i }).click();
    await expect(card).toHaveAttribute('data-details', 'false');
    await expect(card).not.toContainText('Cais detalhado');
    await expectImageBytesRendered(card);

    await waitForSaved(page);
    await page.reload();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 15_000 });
    const reloadedCard = imageCards(page).first();
    await expect(reloadedCard).toHaveAttribute('data-details', 'false');
    await expectImageBytesRendered(reloadedCard);

    await ensureDetailsVisible(reloadedCard);
    await expect(reloadedCard).toContainText('Cais detalhado');
    await expect(reloadedCard).toContainText('Texto de apoio abaixo da foto');

    expect(errors).toEqual([]);
  });
});

test.describe('C4 · M15 — Legenda rica (Tiptap/Markdown), fallback de descrição simples e ampliação', () => {
  test('edita legenda rica com Markdown, mantém conteúdo idêntico no cartão, ampliação e recarga, e preserva fallback de descrição simples', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    const photoBytes = await readFile(TEST_IMAGE_PATH);

    await startProject(page, 'Projeto C4 M15', 'Legenda Rica');
    await triggerImageUpload(
      page,
      { x: 340, y: 200 },
      { name: 'cais-velho.jpg', mimeType: 'image/jpeg', buffer: photoBytes },
    );

    const card = imageCards(page).first();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
    await expectImageBytesRendered(card);

    await editImageRichCaption(page, card, {
      title: 'Cais com legenda rica',
      markdown: RICH_CAPTION_MARKDOWN,
    });

    await card.locator('.nexora-image-details-content').dblclick();
    const editor = card.locator('.nexora-image-editor');
    await editor.getByRole('button', { name: 'Tipografia' }).click();
    await editor.getByRole('button', { name: 'Título Inter' }).click();
    await editor.getByRole('button', { name: 'Cloister Black' }).click();
    await editor.getByRole('button', { name: 'Tamanho do título Padrão' }).click();
    await editor.getByRole('button', { name: '28 px', exact: true }).click();
    await editor.getByRole('button', { name: 'Legenda Inter' }).click();
    await editor.getByRole('button', { name: 'Source Serif 4' }).click();
    await editor.getByRole('button', { name: 'Tamanho da legenda Padrão' }).click();
    await editor.getByRole('button', { name: '18 px', exact: true }).click();
    await editor.locator('.ProseMirror').click();
    await expect(editor.getByRole('group', { name: 'Tipografia', exact: true })).toHaveCount(0);
    await page.keyboard.press('Control+Enter');
    await expect(card.locator('.nexora-image-title')).toHaveCSS('font-family', /Cloister Black/);
    await expect(card.locator('.nexora-image-caption')).toHaveCSS('font-size', '18px');

    // Confirma renderização rica no cartão.
    await expect(card).toContainText('Cais com legenda rica');
    await expect(card.locator('strong').filter({ hasText: 'nautico' })).toBeVisible();
    await expect(card.locator('em').filter({ hasText: 'luz baixa' })).toBeVisible();
    await expect(card.getByRole('link', { name: 'Carta do cais' })).toHaveAttribute(
      'href',
      'https://example.com/cais',
    );
    await expect(card.locator('mark').filter({ hasText: 'marco visual' })).toBeVisible();
    await expect(card.locator('code').filter({ hasText: 'crop()' })).toBeVisible();
    await expect(card.locator('ul li')).toHaveText(['Trapiche norte', 'Ancoradouro sul']);
    await expect(card.locator('blockquote')).toContainText('Nota de campo preservada em legenda rica.');

    // Confirma o mesmo conteúdo rico na leitura ampliada (lightbox).
    const bar = await selectImageCard(card);
    await bar.getByRole('button', { name: 'Ampliar imagem', exact: true }).click();
    const lightbox = page.getByRole('dialog');
    await expect(lightbox).toBeVisible();
    await expectImageBytesRendered(lightbox);
    await expect(lightbox).toContainText('Cais com legenda rica');
    await expect(lightbox.locator('.nx-image-zoom-title')).toHaveCSS('font-size', '28px');
    await expect(lightbox.locator('.nx-image-zoom-rich')).toHaveCSS('font-family', /Source Serif 4/);
    await expect(lightbox.locator('strong').filter({ hasText: 'nautico' })).toBeVisible();
    await expect(lightbox.getByRole('link', { name: 'Carta do cais' })).toHaveAttribute(
      'href',
      'https://example.com/cais',
    );
    await expect(lightbox.locator('ul li')).toHaveText(['Trapiche norte', 'Ancoradouro sul']);
    await expect(lightbox.locator('blockquote')).toContainText('Nota de campo preservada em legenda rica.');
    await page.keyboard.press('Escape');
    await expect(lightbox).toHaveCount(0);

    // Persiste após recarga.
    await waitForSaved(page);
    await page.reload();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 15_000 });
    const reloadedCard = imageCards(page).first();
    await expect(reloadedCard.locator('.nexora-image-title')).toHaveCSS('font-size', '28px');
    await expect(reloadedCard.locator('strong').filter({ hasText: 'nautico' })).toBeVisible();
    await expect(reloadedCard.getByRole('link', { name: 'Carta do cais' })).toBeVisible();
    await expect(reloadedCard.locator('ul li')).toHaveText(['Trapiche norte', 'Ancoradouro sul']);

    // Valida compatibilidade com cartão legado contendo apenas description simples (sem caption).
    await breadcrumbNav(page).getByRole('button', { name: 'Projeto C4 M15' }).click();
    await expect(page).toHaveURL(/\/$/);

    const legacyBackup = JSON.stringify({
      format: 'nexora-workspace-backup',
      schemaVersion: 1,
      exportedAt: Date.now(),
      workspace: {
        id: 'ws-legado-c4',
        name: 'Projeto Legado C4',
        description: '',
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
      canvases: [
        {
          canvas: {
            id: 'cv-legado-c4',
            workspaceId: 'ws-legado-c4',
            parentCanvasId: null,
            name: 'Prancha Legada',
            description: '',
            viewport: { x: 0, y: 0, zoom: 1 },
            createdAt: 1700000000000,
            updatedAt: 1700000000000,
          },
          nodes: [
            {
              id: 'img-legado-1',
              canvasId: 'cv-legado-c4',
              type: 'image',
              position: { x: 240, y: 160 },
              width: 300,
              height: 280,
              zIndex: 1,
              schemaVersion: 1,
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
              data: {
                title: 'Foto legada simples',
                description: 'Descricao plana gravada antes do C4 sem campo caption.',
                src: '/cais-velho.jpg',
                detailsVisible: true,
              },
            },
          ],
          edges: [],
          groups: [],
        },
      ],
    });

    await chooseImportFile(page, 'legado-c4.json', legacyBackup);
    const importDialog = page.getByRole('dialog', {
      name: 'Importar projeto como nova cópia',
    });
    await expect(importDialog).toBeVisible();
    await importDialog.getByRole('button', { name: 'Importar como cópia' }).click();
    await expect(importDialog).toHaveCount(0);

    await page.getByRole('link', { name: 'Projeto Legado C4', exact: true }).click();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    const legacyCard = imageCards(page).first();
    await expect(legacyCard).toContainText('Foto legada simples');
    await expect(legacyCard).toContainText('Descricao plana gravada antes do C4 sem campo caption.');

    expect(errors).toEqual([]);
  });
});

test.describe('C4 · M16 — Leitura expandida: prévia de 144 px, seleção temporária sem histórico e alfinete fixo', () => {
  test('limita prévia automática a 144 px, expande temporariamente ao selecionar sem gerar histórico e fixa altura com Manter texto expandido sem alterar a imagem', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    const photoBytes = await readFile(TEST_IMAGE_PATH);

    await startProject(page, 'Projeto C4 M16', 'Leitura');
    await triggerImageUpload(
      page,
      { x: 340, y: 160 },
      { name: 'cais-velho.jpg', mimeType: 'image/jpeg', buffer: photoBytes },
    );

    const card = imageCards(page).first();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
    await expectImageBytesRendered(card);

    await editImageRichCaption(page, card, {
      title: 'Relatorio extenso do cais',
      markdown: LONG_CAPTION_MARKDOWN,
    });

    // Em repouso (sem seleção), a área de texto respeita o limite de prévia de 144 px e indica continuação.
    await deselectCanvas(page);
    await expect(card).toHaveAttribute('data-selected', 'false');

    const previewMediaBox = await boxOf(mediaFrameOf(card));
    const previewDetailsBox = await boxOf(detailsAreaOf(card));
    expect(previewDetailsBox.height).toBeLessThanOrEqual(160);

    const hasMoreIndicator = await card.evaluate((el) => {
      const details = el.querySelector('.nexora-image-details, .media-details');
      const overflow = details ? details.scrollHeight > details.clientHeight + 2 : false;
      return (
        el.classList.contains('has-more') ||
        el.getAttribute('data-has-more') === 'true' ||
        el.getAttribute('data-truncated') === 'true' ||
        overflow
      );
    });
    expect(hasMoreIndicator).toBe(true);

    // Recarrega para partir de pilha de histórico limpa e comprovar que seleção temporária não cria entrada no Desfazer.
    await waitForSaved(page);
    await page.reload();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 15_000 });
    const freshCard = imageCards(page).first();
    await deselectCanvas(page);

    const undoBtn = page.getByRole('button', { name: 'Desfazer' });
    await expect(undoBtn).toBeDisabled();

    const restingDetailsHeight = (await boxOf(detailsAreaOf(freshCard))).height;
    const restingMediaBox = await boxOf(mediaFrameOf(freshCard));

    // Seleção individual expande a leitura temporariamente sem registrar histórico nem mudar o tamanho da imagem.
    await selectImageCard(freshCard);
    await expect
      .poll(async () => (await boxOf(detailsAreaOf(freshCard))).height)
      .toBeGreaterThan(restingDetailsHeight + 40);
    await expect(undoBtn).toBeDisabled();

    const tempMediaBox = await boxOf(mediaFrameOf(freshCard));
    expect(Math.abs(tempMediaBox.width - restingMediaBox.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(tempMediaBox.height - restingMediaBox.height)).toBeLessThanOrEqual(2);

    // Clicar fora retorna à prévia de 144 px.
    await deselectCanvas(page);
    await expect
      .poll(async () => Math.abs((await boxOf(detailsAreaOf(freshCard))).height - restingDetailsHeight))
      .toBeLessThanOrEqual(6);

    // Ativar "Manter texto expandido" fixa a altura permanente sem alterar o tamanho da imagem.
    await selectImageCard(freshCard);
    const pinBtn = pinExpandedButton(freshCard);
    await expect(pinBtn).toBeVisible();
    await pinBtn.click();

    await deselectCanvas(page);
    const pinnedDetailsHeight = (await boxOf(detailsAreaOf(freshCard))).height;
    const pinnedMediaBox = await boxOf(mediaFrameOf(freshCard));
    expect(pinnedDetailsHeight).toBeGreaterThan(restingDetailsHeight + 40);
    expect(Math.abs(pinnedMediaBox.width - previewMediaBox.width)).toBeLessThanOrEqual(3);
    expect(Math.abs(pinnedMediaBox.height - previewMediaBox.height)).toBeLessThanOrEqual(3);

    // Persiste estado fixado após recarga.
    await waitForSaved(page);
    await page.reload();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 15_000 });
    const reloadedPinnedCard = imageCards(page).first();
    await deselectCanvas(page);
    expect((await boxOf(detailsAreaOf(reloadedPinnedCard))).height).toBeGreaterThan(
      restingDetailsHeight + 40,
    );

    // Desafixar retorna à prévia automática preservando as dimensões da imagem.
    await selectImageCard(reloadedPinnedCard);
    await pinExpandedButton(reloadedPinnedCard).click();
    await deselectCanvas(page);

    await expect
      .poll(async () => (await boxOf(detailsAreaOf(reloadedPinnedCard))).height)
      .toBeLessThanOrEqual(160);
    const unpinnedMediaBox = await boxOf(mediaFrameOf(reloadedPinnedCard));
    expect(Math.abs(unpinnedMediaBox.width - pinnedMediaBox.width)).toBeLessThanOrEqual(3);
    expect(Math.abs(unpinnedMediaBox.height - pinnedMediaBox.height)).toBeLessThanOrEqual(3);

    expect(errors).toEqual([]);
  });
});

test.describe('C4 · M17 — Diálogo de recorte: máscara, oito alças, grade de terços, arraste e cancelamento', () => {
  test('exibe imagem original com oito alças e máscara, permite desenhar/mover/redimensionar contido na imagem, cancela com Esc e aplica somente na confirmação', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    const photoBytes = await readFile(TEST_IMAGE_PATH);

    await startProject(page, 'Projeto C4 M17', 'Recorte Interativo');
    await triggerImageUpload(
      page,
      { x: 340, y: 200 },
      { name: 'cais-velho.jpg', mimeType: 'image/jpeg', buffer: photoBytes },
    );

    const card = imageCards(page).first();
    await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
    await expectImageBytesRendered(card);

    const initialRatio = await mediaAspectRatio(card);

    // Abre diálogo de recorte e verifica imagem original, máscara externa e as 8 alças.
    const dialog = await openCropDialog(page, card);
    const stage = cropStageOf(dialog);
    const box = cropBoxOf(dialog);
    await expect(stage).toBeVisible();
    await expect(box).toBeVisible();

    const shade = dialog.locator(
      '[data-testid="image-crop-shade"], .nx-image-crop-shade, .nexora-crop-shade, .crop-shade',
    );
    await expect(shade.first()).toBeVisible();

    for (const dir of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const) {
      await expect(cropHandleOf(dialog, dir)).toBeVisible();
    }

    const stageImg = stage.locator('img').first();
    await expect
      .poll(async () =>
        stage.evaluate((el) => {
          const img = el.querySelector('img');
          if (!img || !img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) return false;
          const expectedRatio = img.naturalWidth / img.naturalHeight;
          const appliedRatio = Number(el.style.getPropertyValue('--image-ratio'));
          return Number.isFinite(appliedRatio) && Math.abs(appliedRatio - expectedRatio) < 0.01;
        }),
      )
      .toBe(true);
    const imgBox = await boxOf(stageImg);

    // Arrasta para desenhar nova seleção e confirma contenção dentro da imagem e grade ativa durante arraste.
    await page.mouse.move(imgBox.x + imgBox.width * 0.2, imgBox.y + imgBox.height * 0.15);
    await page.mouse.down();
    await page.mouse.move(imgBox.x + imgBox.width * 0.65, imgBox.y + imgBox.height * 0.8, {
      steps: 6,
    });

    const dragActive = await stage.evaluate((el) => {
      const hasDragAttr = Boolean(el.getAttribute('data-drag') || el.getAttribute('data-dragging'));
      const hasGrid = Boolean(
        el.querySelector('[data-testid="image-crop-grid"], .nx-crop-grid, .nexora-crop-grid, .crop-grid'),
      );
      return hasDragAttr || hasGrid;
    });
    expect(dragActive).toBe(true);
    await page.mouse.up();

    const drawnBox = await boxOf(box);
    expect(drawnBox.x).toBeGreaterThanOrEqual(imgBox.x - 2);
    expect(drawnBox.y).toBeGreaterThanOrEqual(imgBox.y - 2);
    expect(drawnBox.x + drawnBox.width).toBeLessThanOrEqual(imgBox.x + imgBox.width + 2);
    expect(drawnBox.y + drawnBox.height).toBeLessThanOrEqual(imgBox.y + imgBox.height + 2);

    // Arrasta dentro da área para mover o recorte mantendo-o contido na imagem.
    await page.mouse.move(drawnBox.x + drawnBox.width / 2, drawnBox.y + drawnBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(drawnBox.x + drawnBox.width / 2 + 40, drawnBox.y + drawnBox.height / 2 + 20, {
      steps: 5,
    });
    await page.mouse.up();

    const movedBox = await boxOf(box);
    expect(movedBox.x).toBeGreaterThan(drawnBox.x + 10);
    expect(movedBox.x + movedBox.width).toBeLessThanOrEqual(imgBox.x + imgBox.width + 2);
    expect(movedBox.y + movedBox.height).toBeLessThanOrEqual(imgBox.y + imgBox.height + 2);

    // Arrasta fora da seleção para iniciar outra área e testa contenção ao extrapolar a borda.
    await page.mouse.move(imgBox.x + imgBox.width * 0.05, imgBox.y + imgBox.height * 0.05);
    await page.mouse.down();
    await page.mouse.move(imgBox.x + imgBox.width * 0.35, imgBox.y + imgBox.height * 1.15, {
      steps: 6,
    });
    await page.mouse.up();

    const clampedBox = await boxOf(box);
    expect(clampedBox.y + clampedBox.height).toBeLessThanOrEqual(imgBox.y + imgBox.height + 2);

    // Esc cancela sem aplicar o recorte no cartão.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(Math.abs((await mediaAspectRatio(card)) - initialRatio)).toBeLessThanOrEqual(0.05);

    // Reabre, desenha um recorte retrato e aplica em "Aplicar recorte".
    const dialogConfirm = await openCropDialog(page, card);
    await drawCropFraction(page, dialogConfirm, { x: 0.3, y: 0.05, width: 0.28, height: 0.9 });
    await dialogConfirm.getByRole('button', { name: 'Aplicar recorte', exact: true }).click();
    await expect(dialogConfirm).toHaveCount(0);

    await expect
      .poll(async () => mediaAspectRatio(card))
      .toBeLessThan(0.85);

    expect(errors).toEqual([]);
  });
});

test.describe('C4 · M18 — Recorte reversível (paisagem, retrato, quadrado), original compartilhado e backup offline', () => {
  test('compara mesma foto em paisagem, retrato e quadrado, restaura e desfaz em um gesto, preserva original único e recupera em perfil limpo', async (
    { baseURL },
    testInfo,
  ) => {
    test.setTimeout(120_000);
    const appBaseURL = baseURL!;
    const photoBytes = await readFile(TEST_IMAGE_PATH);
    const sourceProfileDir = testInfo.outputPath('perfil-c4-origem');
    const cleanProfileDir = testInfo.outputPath('perfil-c4-limpo');

    const projectName = 'Acervo Recortes C4';
    const canvasName = 'Prancha C4';

    let exportedJson = '';
    let exportedFilename = 'acervo-recortes-c4.json';

    // 1. Cria 3 cópias da mesma foto com recortes paisagem, retrato e quadrado + legenda rica + restauração e desfazer.
    const firstSession = await openEdgeProfile(sourceProfileDir, appBaseURL);
    try {
      await blockExternalRequests(firstSession);
      const page = await firstSession.newPage();
      const errors = trackRuntimeErrors(page);

      await startProject(page, projectName, canvasName);
      await triggerImageUpload(
        page,
        { x: 120, y: 200 },
        { name: 'cais-velho.jpg', mimeType: 'image/jpeg', buffer: photoBytes },
      );

      await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 });
      const firstCard = imageCards(page).first();
      await expectImageBytesRendered(firstCard);

      const originalNaturalRatio = await firstCard.locator('img').first().evaluate((el) => {
        const image = el as HTMLImageElement;
        return image.naturalWidth / image.naturalHeight;
      });

      // Duplica duas vezes para obter três cartões compartilhando o mesmo arquivo original.
      let bar = await selectImageCard(firstCard);
      await bar.getByRole('button', { name: 'Duplicar cartão', exact: true }).click();
      await expect(imageCards(page)).toHaveCount(2);

      bar = await selectImageCard(imageCards(page).nth(1));
      await bar.getByRole('button', { name: 'Duplicar cartão', exact: true }).click();
      await expect(imageCards(page)).toHaveCount(3);

      const landscapeCard = imageCards(page).nth(0);
      const portraitCard = imageCards(page).nth(1);
      const squareCard = imageCards(page).nth(2);

      // As cópias nascem com deslocamento pequeno. Separar de cima para baixo.
      for (const [copy, x] of [[squareCard, 995], [portraitCard, 560]] as const) {
        const box = await boxOf(mediaFrameOf(copy));
        await page.mouse.move(box.x + 70, box.y + 70);
        await page.mouse.down();
        await page.mouse.move(box.x + 74, box.y + 70);
        await page.mouse.move(x + 70, 240, { steps: 14 });
        await page.mouse.up();
        await expect.poll(async () => Math.abs((await boxOf(copy)).x - x)).toBeLessThan(75);
      }

      // Cartão 1: recorte Paisagem (largo) + legenda rica + texto expandido fixo.
      await editImageRichCaption(page, landscapeCard, {
        title: 'Versao Paisagem',
        markdown: RICH_CAPTION_MARKDOWN,
      });
      await selectImageCard(landscapeCard);
      if ((await pinExpandedButton(landscapeCard).count()) > 0) {
        await pinExpandedButton(landscapeCard).click();
      }
      const landscapeDialog = await openCropDialog(page, landscapeCard);
      await drawCropFraction(page, landscapeDialog, { x: 0.05, y: 0.25, width: 0.9, height: 0.45 });
      await landscapeDialog.getByRole('button', { name: 'Aplicar recorte', exact: true }).click();
      await expect(landscapeDialog).toHaveCount(0);

      // Cartão 2: recorte Retrato (alto).
      const portraitDialog = await openCropDialog(page, portraitCard);
      await drawCropFraction(page, portraitDialog, { x: 0.32, y: 0.05, width: 0.28, height: 0.9 });
      await portraitDialog.getByRole('button', { name: 'Aplicar recorte', exact: true }).click();
      await expect(portraitDialog).toHaveCount(0);

      // Cartão 3: recorte Quadrado (~1:1 em pixels do original).
      const squareWidthFraction = Math.min(0.8, 0.8 / originalNaturalRatio);
      const squareDialog = await openCropDialog(page, squareCard);
      await drawCropFraction(page, squareDialog, {
        x: (1 - squareWidthFraction) / 2,
        y: 0.1,
        width: squareWidthFraction,
        height: 0.8,
      });
      await squareDialog.getByRole('button', { name: 'Aplicar recorte', exact: true }).click();
      await expect(squareDialog).toHaveCount(0);

      // Confirma proporções distintas dos três recortes a partir da mesma foto.
      await expect.poll(() => mediaAspectRatio(landscapeCard)).toBeGreaterThan(1.4);
      await expect.poll(() => mediaAspectRatio(portraitCard)).toBeLessThan(0.8);
      await expect
        .poll(async () => Math.abs((await mediaAspectRatio(squareCard)) - 1))
        .toBeLessThanOrEqual(0.2);

      // Reabre o recorte retrato, restaura o original, aplica e desfaz em um gesto.
      const restoreDialog = await openCropDialog(page, portraitCard);
      await restoreDialog.getByRole('button', { name: 'Restaurar original', exact: true }).click();
      await restoreDialog.getByRole('button', { name: 'Aplicar recorte', exact: true }).click();
      await expect(restoreDialog).toHaveCount(0);

      await expect
        .poll(async () => Math.abs((await mediaAspectRatio(portraitCard)) - originalNaturalRatio))
        .toBeLessThanOrEqual(0.15);

      await page.getByRole('button', { name: 'Desfazer' }).click();
      await expect.poll(() => mediaAspectRatio(portraitCard)).toBeLessThan(0.8);

      // Salva, recarrega e valida persistência antes de exportar backup.
      await waitForSaved(page);
      await page.reload();
      await expect(imageCards(page)).toHaveCount(3, { timeout: 15_000 });
      await expectImageBytesRendered(imageCards(page).nth(0));
      await expectImageBytesRendered(imageCards(page).nth(1));
      await expectImageBytesRendered(imageCards(page).nth(2));

      // Vai ao Dashboard, confere prévia SVG e exporta backup portátil.
      await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
      await expect(page).toHaveURL(/\/$/);

      const previewSvg = page.getByRole('img', { name: `Prévia de ${canvasName}` });
      await expect(previewSvg).toBeVisible({ timeout: 10_000 });
      await expect(previewSvg.locator('image')).toHaveCount(3);
      await expect(previewSvg.locator('svg[data-image-crop="true"] image')).toHaveCount(3);

      const exportBtn = page.getByRole('button', { name: `Exportar projeto ${projectName}` });
      const [download] = await Promise.all([
        page.waitForEvent('download').catch(async error => {
          const alerts = await page.getByRole('alert').allTextContents();
          throw new Error(`${error} ${alerts.join(' ')}`);
        }),
        exportBtn.click(),
      ]);
      const downloadPath = await download.path();
      expect(downloadPath).toBeTruthy();

      exportedFilename = download.suggestedFilename();
      exportedJson = await readFile(downloadPath!, 'utf-8');

      const parsed = JSON.parse(exportedJson) as PortableBackup;
      expect(parsed.format).toBe('nexora-workspace-backup');
      const exportedImages = parsed.canvases[0]?.nodes.filter((node) => node.type === 'image') ?? [];
      expect(exportedImages).toHaveLength(3);

      // Todos os três cartões compartilham o mesmo assetId e há apenas um arquivo original no backup.
      const assetIds = new Set(exportedImages.map((node) => node.data?.assetId).filter(Boolean));
      expect(assetIds.size).toBe(1);
      expect(countBackupAssets(parsed.images)).toBe(1);

      // Valida contratos aprovados: crop normalizado 0..1, caption Tiptap doc, description fallback e textExpanded.
      const ratios: number[] = [];
      for (const node of exportedImages) {
        const crop = node.data?.crop;
        expect(crop).toBeDefined();
        expect(crop!.x).toBeGreaterThanOrEqual(0);
        expect(crop!.y).toBeGreaterThanOrEqual(0);
        expect(crop!.width).toBeGreaterThan(0);
        expect(crop!.height).toBeGreaterThan(0);
        expect(crop!.x + crop!.width).toBeLessThanOrEqual(1.001);
        expect(crop!.y + crop!.height).toBeLessThanOrEqual(1.001);
        ratios.push((crop!.width * originalNaturalRatio) / crop!.height);
      }

      ratios.sort((a, b) => a - b);
      expect(ratios[0]).toBeLessThan(0.85); // retrato
      expect(Math.abs(ratios[1] - 1)).toBeLessThanOrEqual(0.25); // quadrado
      expect(ratios[2]).toBeGreaterThan(1.35); // paisagem

      const captionedNode = exportedImages.find((node) => node.data?.title === 'Versao Paisagem');
      expect(captionedNode).toBeDefined();
      expect(captionedNode?.data?.caption?.type).toBe('doc');
      expect(captionedNode?.data?.description).toContain('nautico');
      expect(captionedNode?.data?.textExpanded).toBe(true);

      expect(errors).toEqual([]);
    } finally {
      await firstSession.close();
    }

    // 2. Importa o backup em um perfil limpo independente (sem rede externa) e valida os 3 recortes e a legenda rica.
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

      await expect(imageCards(page)).toHaveCount(3, { timeout: 10_000 });
      const restoredRatios: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        const current = imageCards(page).nth(i);
        await expectImageBytesRendered(current);
        restoredRatios.push(await mediaAspectRatio(current));
      }
      restoredRatios.sort((a, b) => a - b);
      expect(restoredRatios[0]).toBeLessThan(0.85);
      expect(Math.abs(restoredRatios[1] - 1)).toBeLessThanOrEqual(0.25);
      expect(restoredRatios[2]).toBeGreaterThan(1.35);

      const captionedCard = imageCards(page).filter({ hasText: 'Versao Paisagem' }).first();
      await expect(captionedCard.locator('strong').filter({ hasText: 'nautico' })).toBeVisible();
      await expect(captionedCard.getByRole('link', { name: 'Carta do cais' })).toBeVisible();

      expect(errors).toEqual([]);
    } finally {
      await cleanSession.close();
    }
  });
});
