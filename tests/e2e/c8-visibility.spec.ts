import { createHash } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

const TOTAL_CARDS = 1000;
const EXPECTED_EDGES = 742;
const VIEWPORT = { width: 1440, height: 900 } as const;
const PROJECT_NAME = 'Regressão Visibilidade C8 1000';
const CANVAS_NAME = 'Quadro Virtualizado 1000';

const NEAR_CARD_INDEX = 0; // col 0, row 0 -> (160, 120)
const NEAR_CARD_TITLE = 'Cartão 0001';
const NEAR_EDGE_LABELS = ['Ligação próxima 1-2', 'Ligação próxima 1-33'] as const;

const FAR_CARD_INDEX = 956; // col 28, row 29 -> (9120, 6500), fora da câmera inicial
const FAR_CARD_TITLE = 'Cartão 0957';
const FAR_EDGE_LABELS = [
  'Ligação distante 925-957',
  'Ligação distante 957-958',
  'Ligação distante 957-989',
] as const;

type PortableImageAsset = {
  id: string;
  mimeType: 'image/png';
  size: number;
  sha256: string;
  data: string;
};

type SyntheticBoardBackup = {
  json: string;
  fileName: string;
  totalCards: number;
  totalEdges: number;
};

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let bit = 0; bit < 8; bit += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createPngChunk(type: string, data: Buffer): Buffer {
  const typeBuffer = Buffer.from(type, 'ascii');
  const lengthBuffer = Buffer.alloc(4);
  lengthBuffer.writeUInt32BE(data.length, 0);

  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([lengthBuffer, typeBuffer, data, crcBuffer]);
}

function createSyntheticPng(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  const [r, g, b] = rgb;
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      const accent = (x + y) % 16 === 0 ? 24 : 0;
      raw[px] = Math.min(255, r + accent);
      raw[px + 1] = Math.min(255, g + accent);
      raw[px + 2] = Math.min(255, b + accent);
    }
  }

  return Buffer.concat([
    signature,
    createPngChunk('IHDR', ihdr),
    createPngChunk('IDAT', deflateSync(raw)),
    createPngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createPortableImagePool(): PortableImageAsset[] {
  const palette: ReadonlyArray<readonly [number, number, number]> = [
    [52, 84, 122],
    [138, 72, 46],
    [58, 108, 86],
    [112, 68, 128],
    [146, 110, 44],
    [68, 96, 114],
  ];

  return palette.map((rgb, index) => {
    const png = createSyntheticPng(64, 64, rgb);
    return {
      id: `asset-c8-${index + 1}`,
      mimeType: 'image/png',
      size: png.byteLength,
      sha256: createHash('sha256').update(png).digest('hex'),
      data: png.toString('base64'),
    };
  });
}

function buildLargeBoardBackup(): SyntheticBoardBackup {
  const stamp = 1_735_000_000_000;
  const workspaceId = 'ws-c8-visibility-1000';
  const canvasId = 'canvas-c8-visibility-1000';

  const imagePool = createPortableImagePool();
  const usedAssetIds = new Set<string>();
  const columns = Math.max(8, Math.ceil(Math.sqrt(TOTAL_CARDS)));
  const startX = 160;
  const startY = 120;
  const spacingX = 320;
  const spacingY = 220;

  const nodes: Array<Record<string, unknown>> = [];
  let imageCards = 0;
  let shapeCards = 0;

  for (let index = 0; index < TOTAL_CARDS; index += 1) {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const id = `card-1000-${index + 1}`;
    const labelNumber = String(index + 1).padStart(4, '0');
    const position = {
      x: startX + col * spacingX,
      y: startY + row * spacingY,
    };

    const isImage = index === 2 || (index > 2 && index % 7 === 0);
    const isShape = !isImage && index > 2 && index % 6 === 0;

    if (isImage) {
      const asset = imagePool[imageCards % imagePool.length]!;
      usedAssetIds.add(asset.id);
      imageCards += 1;
      nodes.push({
        id,
        canvasId,
        type: 'image',
        position,
        width: 240,
        height: 160,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: stamp,
        updatedAt: stamp,
        data: {
          title: `Imagem ${labelNumber}`,
          description: `Registro visual sintético ${labelNumber} para regressão C8.`,
          assetId: asset.id,
          pixelWidth: 64,
          pixelHeight: 64,
          detailsVisible: false,
        },
      });
    } else if (isShape) {
      shapeCards += 1;
      nodes.push({
        id,
        canvasId,
        type: 'shape',
        position,
        width: 220,
        height: 130,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: stamp,
        updatedAt: stamp,
        data: {
          kind: shapeCards % 2 === 0 ? 'circle' : 'rectangle',
          title: `Forma ${labelNumber}`,
        },
      });
    } else {
      nodes.push({
        id,
        canvasId,
        type: 'text',
        position,
        width: 240,
        height: 140,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: stamp,
        updatedAt: stamp,
        data: {
          title: `Cartão ${labelNumber}`,
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: `Conteúdo sintético ${labelNumber} para validação de visibilidade em escala.`,
                  },
                ],
              },
            ],
          },
          presentation: 'note',
        },
      });
    }
  }

  const incidentLabelByPair = new Map<string, string>([
    [`${NEAR_CARD_INDEX}->${NEAR_CARD_INDEX + 1}`, NEAR_EDGE_LABELS[0]],
    [`${NEAR_CARD_INDEX}->${NEAR_CARD_INDEX + columns}`, NEAR_EDGE_LABELS[1]],
    [`${FAR_CARD_INDEX - columns}->${FAR_CARD_INDEX}`, FAR_EDGE_LABELS[0]],
    [`${FAR_CARD_INDEX}->${FAR_CARD_INDEX + 1}`, FAR_EDGE_LABELS[1]],
    [`${FAR_CARD_INDEX}->${FAR_CARD_INDEX + columns}`, FAR_EDGE_LABELS[2]],
  ]);

  const edgePaths = ['rounded', 'orthogonal', 'straight', 'bezier'] as const;
  const edges: Array<Record<string, unknown>> = [];
  const edgePairs = new Set<string>();

  const pushEdge = (
    sourceIndex: number,
    targetIndex: number,
    sourceHandle: string,
    targetHandle: string,
  ) => {
    if (sourceIndex === targetIndex || sourceIndex >= TOTAL_CARDS || targetIndex >= TOTAL_CARDS) {
      return;
    }
    const source = `card-1000-${sourceIndex + 1}`;
    const target = `card-1000-${targetIndex + 1}`;
    const key = source < target ? `${source}|${target}` : `${target}|${source}`;
    if (edgePairs.has(key)) {
      return;
    }
    edgePairs.add(key);
    const edgeIdx = edges.length;
    edges.push({
      id: `edge-1000-${edgeIdx + 1}`,
      canvasId,
      source,
      target,
      sourceHandle,
      targetHandle,
      label: incidentLabelByPair.get(`${sourceIndex}->${targetIndex}`) ?? '',
      path: edgePaths[edgeIdx % edgePaths.length]!,
      direction: edgeIdx % 3 === 0 ? 'none' : 'forward',
      color: '#878783',
      createdAt: stamp,
      updatedAt: stamp,
    });
  };

  for (let index = 0; index < TOTAL_CARDS; index += 1) {
    const col = index % columns;
    if (col + 1 < columns && index + 1 < TOTAL_CARDS && index % 2 === 0) {
      pushEdge(index, index + 1, 'right', 'left');
    }
    if (index + columns < TOTAL_CARDS && index % 4 === 0) {
      pushEdge(index, index + columns, 'bottom', 'top');
    }
  }

  const images = imagePool.filter((asset) => usedAssetIds.has(asset.id));

  const payload = {
    format: 'nexora-workspace-backup',
    schemaVersion: 1,
    exportedAt: stamp,
    workspace: {
      id: workspaceId,
      name: PROJECT_NAME,
      description: 'Projeto sintético descartável de 1.000 cartões para regressão de visibilidade C8.',
      createdAt: stamp,
      updatedAt: stamp,
    },
    canvases: [
      {
        canvas: {
          id: canvasId,
          workspaceId,
          parentCanvasId: null,
          name: CANVAS_NAME,
          description: 'Canvas sintético de 1.000 cartões e 742 ligações.',
          viewport: { x: 0, y: 0, zoom: 1 },
          createdAt: stamp,
          updatedAt: stamp,
        },
        nodes,
        edges,
        groups: [],
      },
    ],
    images,
  };

  return {
    json: JSON.stringify(payload),
    fileName: 'nexora-c8-visibilidade-1000.json',
    totalCards: nodes.length,
    totalEdges: edges.length,
  };
}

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

function openDisposableEdgeProfile(profileDir: string, baseURL: string) {
  return chromium.launchPersistentContext(profileDir, {
    channel: 'msedge',
    headless: true,
    baseURL,
    viewport: VIEWPORT,
  });
}

async function importLargeBoard(page: Page, backup: SyntheticBoardBackup) {
  await page.goto('/');
  const importButton = page.getByRole('button', { name: 'Importar projeto' });
  await expect(importButton).toBeVisible({ timeout: 15_000 });

  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    importButton.click(),
  ]);
  await fileChooser.setFiles({
    name: backup.fileName,
    mimeType: 'application/json',
    buffer: Buffer.from(backup.json, 'utf-8'),
  });

  const importDialog = page.getByRole('dialog', {
    name: 'Importar projeto como nova cópia',
  });
  await expect(importDialog).toBeVisible({ timeout: 10_000 });
  await importDialog.getByRole('button', { name: 'Importar como cópia' }).click();
  await expect(importDialog).toHaveCount(0, { timeout: 30_000 });

  const projectLink = page.getByRole('link', { name: PROJECT_NAME, exact: true });
  await expect(projectLink).toBeVisible({ timeout: 15_000 });
  await projectLink.click();

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 20_000 });
  await expect(
    page
      .getByRole('navigation', { name: 'Caminho do canvas' })
      .getByText(CANVAS_NAME, { exact: true }),
  ).toHaveAttribute('aria-current', 'page', { timeout: 15_000 });
}

async function locateElementBySearch(page: Page, title: string) {
  const navPanel = page.getByRole('complementary', { name: 'Navegação do projeto' });
  if ((await navPanel.count()) === 0) {
    await page.getByRole('button', { name: 'Abrir painel de navegação' }).click();
    await expect(navPanel).toBeVisible({ timeout: 5_000 });
  }

  await page.getByRole('tab', { name: 'Elementos' }).click();
  const searchInput = page.getByRole('searchbox', { name: 'Buscar elementos' });
  await expect(searchInput).toBeVisible({ timeout: 5_000 });
  await searchInput.fill(title);

  const resultButton = page
    .getByRole('list', { name: 'Lista de elementos do canvas' })
    .getByRole('button', { name: new RegExp(title) })
    .first();
  await expect(resultButton).toBeVisible({ timeout: 10_000 });
  await resultButton.click();
}

function cardByTitle(page: Page, title: string): Locator {
  return page.locator('[data-testid^="node-"]').filter({ hasText: title }).first();
}

function edgeLabelByText(page: Page, label: string): Locator {
  return page.locator('.nexora-edge-label').filter({ hasText: label });
}

async function expectCardInViewport(card: Locator) {
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () => {
      const box = await card.boundingBox();
      if (!box) return false;
      return (
        box.width > 0 &&
        box.height > 0 &&
        box.x + box.width > 0 &&
        box.y + box.height > 0 &&
        box.x < VIEWPORT.width &&
        box.y < VIEWPORT.height
      );
    })
    .toBe(true);
}

test.describe('C8 · Regressão de visibilidade e windowing em quadro grande (1.000 cartões, 742 ligações)', () => {
  test('preserva contagens lógicas, revela elementos próximos e distantes pela busca com arestas incidentes, minimapa e escopo completo de exportação', async (
    { baseURL },
    testInfo,
  ) => {
    test.setTimeout(90_000);
    const appBaseURL = baseURL!;
    const profileDir = testInfo.outputPath('perfil-c8-visibilidade-1000');
    const backup = buildLargeBoardBackup();

    expect(backup.totalCards).toBe(TOTAL_CARDS);
    expect(backup.totalEdges).toBe(EXPECTED_EDGES);

    const context = await openDisposableEdgeProfile(profileDir, appBaseURL);
    try {
      await blockExternalRequests(context);
      const page = await context.newPage();
      const errors = trackRuntimeErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      // 1. Importa o projeto sintético de 1.000 cartões e 742 ligações e abre o quadro
      await importLargeBoard(page, backup);

      const board = page.getByTestId('nexora-board');
      await expect(board).toHaveAttribute('data-node-count', String(TOTAL_CARDS), {
        timeout: 20_000,
      });
      await expect(board).toHaveAttribute('data-edge-count', String(EXPECTED_EDGES), {
        timeout: 20_000,
      });

      // 2. Confirma que o windowing do React Flow mantém o DOM enxuto,
      //    com o cartão próximo visível e o distante fora do DOM inicial
      const nearCard = cardByTitle(page, NEAR_CARD_TITLE);
      const farCard = cardByTitle(page, FAR_CARD_TITLE);

      await expectCardInViewport(nearCard);
      for (const label of NEAR_EDGE_LABELS) {
        await expect(edgeLabelByText(page, label)).toBeVisible({ timeout: 10_000 });
      }

      const initialDomNodes = await page.locator('.react-flow__node').count();
      const initialDomEdges = await page.locator('.react-flow__edge').count();
      expect(initialDomNodes).toBeGreaterThan(0);
      expect(initialDomNodes).toBeLessThan(TOTAL_CARDS);
      expect(initialDomEdges).toBeGreaterThan(0);
      expect(initialDomEdges).toBeLessThan(EXPECTED_EDGES);

      await expect(farCard).toHaveCount(0);
      for (const label of FAR_EDGE_LABELS) {
        await expect(edgeLabelByText(page, label)).toHaveCount(0);
      }

      // 3. Busca revela elemento distante fora da câmera e suas arestas incidentes
      await locateElementBySearch(page, FAR_CARD_TITLE);
      await expectCardInViewport(farCard);
      await expect(farCard).toHaveAttribute('data-selected', 'true');
      for (const label of FAR_EDGE_LABELS) {
        await expect(edgeLabelByText(page, label)).toBeVisible({ timeout: 10_000 });
      }

      await expect(nearCard).toHaveCount(0);
      await expect(board).toHaveAttribute('data-node-count', String(TOTAL_CARDS));
      await expect(board).toHaveAttribute('data-edge-count', String(EXPECTED_EDGES));

      // 4. Busca retorna ao elemento próximo e restaura suas arestas incidentes
      await locateElementBySearch(page, NEAR_CARD_TITLE);
      await expectCardInViewport(nearCard);
      await expect(nearCard).toHaveAttribute('data-selected', 'true');
      for (const label of NEAR_EDGE_LABELS) {
        await expect(edgeLabelByText(page, label)).toBeVisible({ timeout: 10_000 });
      }

      await expect(farCard).toHaveCount(0);
      for (const label of FAR_EDGE_LABELS) {
        await expect(edgeLabelByText(page, label)).toHaveCount(0);
      }

      // 5. Minimapa continua cobrindo todos os nós lógicos, inclusive os fora da câmera
      const minimapToggle = page.getByTestId('minimap-toggle');
      await minimapToggle.click();
      await expect(minimapToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('minimap-panel')).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('.react-flow__minimap-mask')).toBeVisible();
      await expect(page.locator('.react-flow__minimap-node')).toHaveCount(TOTAL_CARDS, {
        timeout: 15_000,
      });
      await minimapToggle.click();
      await expect(minimapToggle).toHaveAttribute('aria-expanded', 'false');

      // 6. Exportação no escopo "Canvas inteiro" inclui todos os elementos fora da câmera
      await page.getByTestId('export-open').click();
      const exportDialog = page.getByTestId('export-dialog');
      await expect(exportDialog).toBeVisible({ timeout: 10_000 });

      const fullCanvasScope = page.getByTestId('export-scope-canvas');
      await fullCanvasScope.click();
      await expect(fullCanvasScope).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('export-counts')).toHaveText(
        /1\.?000 cartões · 0 grupos · 742 relações/,
        { timeout: 15_000 },
      );

      const dimensionsText = await page.getByTestId('export-dimensions').innerText();
      const dimensionsMatch = dimensionsText.match(/(\d+)\s*×\s*(\d+)\s*px/);
      expect(dimensionsMatch).not.toBeNull();
      const exportWidth = Number(dimensionsMatch![1]);
      const exportHeight = Number(dimensionsMatch![2]);
      expect(exportWidth).toBeGreaterThan(9_000);
      expect(exportHeight).toBeGreaterThan(6_000);

      await page.keyboard.press('Escape');
      await expect(exportDialog).toHaveCount(0);

      // 7. Garante ausência de erros de console e exceções não tratadas
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await rm(profileDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});
