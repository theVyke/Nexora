import { createHash } from 'node:crypto';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import { deflateSync } from 'node:zlib';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

type ScaleScenario = {
  totalCards: number;
  projectName: string;
  canvasName: string;
};

type FrameSampleSummary = {
  frames: number;
  over50ms: number;
  over100ms: number;
  maxFrameMs: number;
};

type ViewportTransform = {
  x: number;
  y: number;
  zoom: number;
};

type PortableImageAsset = {
  id: string;
  mimeType: 'image/png';
  size: number;
  sha256: string;
  data: string;
};

type GeneratedBackup = {
  json: string;
  fileName: string;
  counts: {
    totalCards: number;
    textCards: number;
    imageCards: number;
    shapeCards: number;
    connections: number;
    uniqueImageAssets: number;
  };
  firstCardTitle: string;
  secondCardTitle: string;
};

type PerformanceReport = {
  tag: 'f09-performance';
  scale: number;
  counts: GeneratedBackup['counts'];
  environment: {
    cpuModel: string;
    cpuCores: number;
    platform: string;
    arch: string;
    memoryMiB: number;
    browserChannel: string;
    browserVersion: string | null;
    userAgent: string;
    viewport: { width: number; height: number };
  };
  timingsMs: {
    import: number;
    opening: number;
    pan: number;
    zoom: number;
    selection: number;
    drag: number;
    save: number;
  };
  longFrames: {
    totalFrames: number;
    over50ms: number;
    over100ms: number;
    maxFrameMs: number;
    byGesture: {
      pan: FrameSampleSummary;
      zoom: FrameSampleSummary;
      selection: FrameSampleSummary;
      drag: FrameSampleSummary;
    };
  };
};

type PerfWindow = Window & {
  __nexoraPerfFrames?: {
    running: boolean;
    rafId: number;
    lastTs: number | null;
    deltas: number[];
  };
};

const SCALES: readonly ScaleScenario[] = [
  { totalCards: 100, projectName: 'Escala Sintética 100', canvasName: 'Mapa 100' },
  { totalCards: 500, projectName: 'Escala Sintética 500', canvasName: 'Mapa 500' },
  { totalCards: 1000, projectName: 'Escala Sintética 1000', canvasName: 'Mapa 1000' },
];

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

  const crcInput = Buffer.concat([typeBuffer, data]);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBuffer, typeBuffer, data, crcBuffer]);
}

function createSyntheticPng(width: number, height: number, rgb: readonly [number, number, number]): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8 bits por canal
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  const [r, g, b] = rgb;
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filtro None
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      const accent = (x + y) % 16 === 0 ? 24 : 0;
      raw[px] = Math.min(255, r + accent);
      raw[px + 1] = Math.min(255, g + accent);
      raw[px + 2] = Math.min(255, b + accent);
    }
  }

  const compressed = deflateSync(raw);
  return Buffer.concat([
    signature,
    createPngChunk('IHDR', ihdr),
    createPngChunk('IDAT', compressed),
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
      id: `asset-sintetico-${index + 1}`,
      mimeType: 'image/png',
      size: png.byteLength,
      sha256: createHash('sha256').update(png).digest('hex'),
      data: png.toString('base64'),
    };
  });
}

function buildSyntheticBackup(scenario: ScaleScenario): GeneratedBackup {
  const { totalCards, projectName, canvasName } = scenario;
  const stamp = 1_734_945_600_000;
  const workspaceId = `ws-f09-${totalCards}`;
  const canvasId = `canvas-f09-${totalCards}`;

  const imagePool = createPortableImagePool();
  const usedAssetIds = new Set<string>();
  const columns = Math.max(8, Math.ceil(Math.sqrt(totalCards)));
  const startX = 160;
  const startY = 120;
  const spacingX = 320;
  const spacingY = 220;

  const nodes: Array<Record<string, unknown>> = [];
  let textCards = 0;
  let imageCards = 0;
  let shapeCards = 0;

  for (let index = 0; index < totalCards; index += 1) {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const id = `card-${totalCards}-${index + 1}`;
    const labelNumber = String(index + 1).padStart(4, '0');
    const position = {
      x: startX + col * spacingX,
      y: startY + row * spacingY,
    };

    // Os dois primeiros cartões são notas fixas para seleção e arraste determinísticos;
    // o terceiro já é uma imagem visível na abertura inicial.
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
          description: `Registro visual sintético ${labelNumber} para medição F09.`,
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
      textCards += 1;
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
                    text: `Conteúdo sintético ${labelNumber} para ensaio de desempenho em escala.`,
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

  const edgePaths = ['rounded', 'orthogonal', 'straight', 'bezier'] as const;
  const edges: Array<Record<string, unknown>> = [];
  const edgePairs = new Set<string>();

  const pushEdge = (sourceIndex: number, targetIndex: number, sourceHandle: string, targetHandle: string) => {
    if (sourceIndex === targetIndex || sourceIndex >= totalCards || targetIndex >= totalCards) {
      return;
    }
    const source = `card-${totalCards}-${sourceIndex + 1}`;
    const target = `card-${totalCards}-${targetIndex + 1}`;
    const key = source < target ? `${source}|${target}` : `${target}|${source}`;
    if (edgePairs.has(key)) {
      return;
    }
    edgePairs.add(key);
    const edgeIdx = edges.length;
    edges.push({
      id: `edge-${totalCards}-${edgeIdx + 1}`,
      canvasId,
      source,
      target,
      sourceHandle,
      targetHandle,
      label: '',
      path: edgePaths[edgeIdx % edgePaths.length]!,
      direction: edgeIdx % 3 === 0 ? 'none' : 'forward',
      color: '#878783',
      createdAt: stamp,
      updatedAt: stamp,
    });
  };

  for (let index = 0; index < totalCards; index += 1) {
    const col = index % columns;
    if (col + 1 < columns && index + 1 < totalCards && index % 2 === 0) {
      pushEdge(index, index + 1, 'right', 'left');
    }
    if (index + columns < totalCards && index % 4 === 0) {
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
      name: projectName,
      description: `Projeto sintético descartável com ${totalCards} cartões para F09.5.`,
      createdAt: stamp,
      updatedAt: stamp,
    },
    canvases: [
      {
        canvas: {
          id: canvasId,
          workspaceId,
          parentCanvasId: null,
          name: canvasName,
          description: `Canvas sintético de ${totalCards} cartões.`,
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
    fileName: `nexora-f09-escala-${totalCards}.json`,
    counts: {
      totalCards,
      textCards,
      imageCards,
      shapeCards,
      connections: edges.length,
      uniqueImageAssets: images.length,
    },
    firstCardTitle: 'Cartão 0001',
    secondCardTitle: 'Cartão 0002',
  };
}

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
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
    viewport: { width: 1440, height: 900 },
  });
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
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

// C1: primeiro deslocamento refletido no DOM, separado da duração do gesto.
async function watchFirstMove(target: Locator) {
  await target.evaluate(el => {
    const node = el.closest<HTMLElement>('.react-flow__node, .react-flow__viewport')!;
    const initial = node.style.transform;
    window.addEventListener('pointerdown', () => {
      const start = performance.now();
      const observer = new MutationObserver(() => {
        if (node.style.transform === initial) return;
        observer.disconnect();
        node.dataset.firstMoveMs = String(performance.now() - start);
      });
      observer.observe(node, { attributes: true, attributeFilter: ['style'] });
    }, { once: true, capture: true });
  });
}

async function firstMoveMs(target: Locator) {
  const value = await target.evaluate(el =>
    el.closest<HTMLElement>('.react-flow__node, .react-flow__viewport')?.dataset.firstMoveMs);
  expect(value).toBeDefined();
  return roundMs(Number(value));
}

async function waitTwoFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function startFrameSampling(page: Page) {
  await page.evaluate(() => {
    const w = window as PerfWindow;
    if (w.__nexoraPerfFrames?.running) {
      cancelAnimationFrame(w.__nexoraPerfFrames.rafId);
    }
    const state = {
      running: true,
      rafId: 0,
      lastTs: null as number | null,
      deltas: [] as number[],
    };
    const tick = (now: number) => {
      if (!state.running) {
        return;
      }
      if (state.lastTs !== null) {
        state.deltas.push(now - state.lastTs);
      }
      state.lastTs = now;
      state.rafId = requestAnimationFrame(tick);
    };
    w.__nexoraPerfFrames = state;
    state.rafId = requestAnimationFrame(tick);
  });
}

async function stopFrameSampling(page: Page): Promise<FrameSampleSummary> {
  await waitTwoFrames(page);
  return page.evaluate(() => {
    const w = window as PerfWindow;
    const state = w.__nexoraPerfFrames;
    if (!state) {
      return { frames: 0, over50ms: 0, over100ms: 0, maxFrameMs: 0 };
    }
    state.running = false;
    cancelAnimationFrame(state.rafId);
    const deltas = state.deltas;
    let over50ms = 0;
    let over100ms = 0;
    let maxFrameMs = 0;
    for (const delta of deltas) {
      if (delta > 50) over50ms += 1;
      if (delta > 100) over100ms += 1;
      if (delta > maxFrameMs) maxFrameMs = delta;
    }
    return {
      frames: deltas.length,
      over50ms,
      over100ms,
      maxFrameMs: Math.round(maxFrameMs * 10) / 10,
    };
  });
}

async function getViewportTransform(page: Page): Promise<ViewportTransform> {
  return page.locator('.react-flow__viewport').evaluate((el) => {
    const raw = window.getComputedStyle(el).transform;
    if (!raw || raw === 'none') {
      return { x: 0, y: 0, zoom: 1 };
    }
    const matrix = new DOMMatrixReadOnly(raw);
    return {
      x: matrix.m41,
      y: matrix.m42,
      zoom: matrix.a,
    };
  });
}

async function waitForSaved(page: Page, timeout = 25_000) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout });
}

test.describe('F09.5 — Medição de desempenho em escala com projeto pessoal importado', () => {
  test.describe.configure({ mode: 'serial' });

  for (const scenario of SCALES) {
    test(`mede abertura, pan, zoom, seleção, arraste e salvamento com ${scenario.totalCards} cartões`, async (
      { baseURL },
      testInfo,
    ) => {
      test.setTimeout(90_000);
      const appBaseURL = baseURL!;
      const profileDir = testInfo.outputPath(`perfil-f09-${scenario.totalCards}`);
      const generated = buildSyntheticBackup(scenario);

      const context = await openDisposableEdgeProfile(profileDir, appBaseURL);
      try {
        await blockExternalRequests(context);
        const page = await context.newPage();
        const errors = trackRuntimeErrors(page);
        await page.emulateMedia({ reducedMotion: 'reduce' });

        // 1. Importação do projeto pessoal sintético via fluxo existente de backup
        await page.goto('/');
        await expect(page.getByRole('button', { name: 'Importar projeto' })).toBeVisible({
          timeout: 15_000,
        });

        const importStart = performance.now();
        await chooseImportFile(page, generated.fileName, generated.json);
        const importDialog = page.getByRole('dialog', {
          name: 'Importar projeto como nova cópia',
        });
        await expect(importDialog).toBeVisible({ timeout: 10_000 });
        await importDialog.getByRole('button', { name: 'Importar como cópia' }).click();
        await expect(importDialog).toHaveCount(0, { timeout: 30_000 });

        const projectLink = page.getByRole('link', {
          name: scenario.projectName,
          exact: true,
        });
        await expect(projectLink).toBeVisible({ timeout: 15_000 });
        const importMs = performance.now() - importStart;

        // 2. Abertura do canvas e renderização inicial (incluindo imagem e conexões)
        const openingStart = performance.now();
        await projectLink.click();
        await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 20_000 });
        await expect(
          breadcrumbNav(page).getByText(scenario.canvasName, { exact: true }),
        ).toHaveAttribute('aria-current', 'page', { timeout: 15_000 });

        const firstCard = page
          .locator('[data-testid^="node-"]')
          .filter({ hasText: generated.firstCardTitle })
          .first();
        const secondCard = page
          .locator('[data-testid^="node-"]')
          .filter({ hasText: generated.secondCardTitle })
          .first();
        await expect(firstCard).toBeVisible({ timeout: 20_000 });
        const board = page.getByTestId('nexora-board');
        if ((await board.getAttribute('data-virtualized')) === 'true') {
          // A cena inicial de 1440 × 900 contém 4 × 4 cartões e oito ligações horizontais.
          // O total do grafo é independente da quantidade de elementos montados.
          await expect(board).toHaveAttribute('data-node-count', String(generated.counts.totalCards));
          await expect(board).toHaveAttribute('data-edge-count', String(generated.counts.connections));
          await expect.poll(() => page.locator('.react-flow__node').count()).toBeGreaterThanOrEqual(16);
          await expect.poll(() => page.locator('.react-flow__edge').count()).toBeGreaterThanOrEqual(8);
        } else {
          await expect(page.locator('.react-flow__node')).toHaveCount(
            generated.counts.totalCards,
            { timeout: 20_000 },
          );
          await expect(page.locator('.react-flow__edge')).toHaveCount(
            generated.counts.connections,
            { timeout: 20_000 },
          );
        }

        const firstImage = page.locator('.nexora-image-card img').first();
        await expect(firstImage).toBeVisible({ timeout: 15_000 });
        await expect
          .poll(() =>
            firstImage.evaluate((el) =>
              el instanceof HTMLImageElement && el.complete ? el.naturalWidth : 0,
            ),
          )
          .toBeGreaterThan(0);
        await waitTwoFrames(page);
        const openingMs = performance.now() - openingStart;

        // 3. Pan real via ferramenta "Mover vista" com verificação de deslocamento da câmera
        const panButton = canvasToolbar(page).getByRole('button', {
          name: 'Mover vista',
          exact: true,
        });
        const selectButton = canvasToolbar(page).getByRole('button', {
          name: 'Selecionar',
          exact: true,
        });
        await panButton.click();
        await expect(panButton).toHaveAttribute('aria-pressed', 'true');

        const beforePan = await getViewportTransform(page);
        const camera = page.locator('.react-flow__viewport');
        await watchFirstMove(camera);
        await startFrameSampling(page);
        const panStart = performance.now();
        await page.mouse.move(60, 220);
        await page.mouse.down();
        await page.mouse.move(180, 320, { steps: 10 });
        await page.mouse.up();
        const panMs = performance.now() - panStart;
        const panFrames = await stopFrameSampling(page);
        const firstPan = await firstMoveMs(camera);

        const afterPan = await getViewportTransform(page);
        expect(Math.hypot(afterPan.x - beforePan.x, afterPan.y - beforePan.y)).toBeGreaterThan(20);

        await selectButton.click();
        await expect(selectButton).toHaveAttribute('aria-pressed', 'true');

        // 4. Zoom real via roda do mouse com verificação de escala e indicador
        const zoomIndicator = page.getByTestId('zoom-indicator');
        const beforeZoom = await getViewportTransform(page);
        const beforeZoomLabel = (await zoomIndicator.textContent())?.trim() ?? '';

        await startFrameSampling(page);
        const zoomStart = performance.now();
        await page.mouse.move(720, 450);
        await page.mouse.wheel(0, 240);
        await expect
          .poll(async () => Math.abs((await getViewportTransform(page)).zoom - beforeZoom.zoom))
          .toBeGreaterThan(0.05);
        const zoomMs = performance.now() - zoomStart;
        const zoomFrames = await stopFrameSampling(page);

        const afterZoomLabel = (await zoomIndicator.textContent())?.trim() ?? '';
        expect(afterZoomLabel).not.toBe(beforeZoomLabel);

        // Restaura 100% para manter os cartões iniciais acessíveis para seleção e arraste
        await zoomIndicator.click();
        await expect(zoomIndicator).toHaveText('100%', { timeout: 5_000 });
        await waitTwoFrames(page);

        // 5. Seleção simples e múltipla com verificação de estado selecionado
        await expect(firstCard).toHaveAttribute('data-selected', 'false');
        await startFrameSampling(page);
        const selectionStart = performance.now();
        await firstCard.click({ position: { x: 64, y: 28 } });
        await expect(firstCard).toHaveAttribute('data-selected', 'true');
        await page.keyboard.down('Shift');
        await secondCard.click({ position: { x: 64, y: 28 } });
        await page.keyboard.up('Shift');
        await expect(secondCard).toHaveAttribute('data-selected', 'true');
        await expect(page.locator('[data-testid^="node-"][data-selected="true"]')).toHaveCount(2);
        const selectionMs = performance.now() - selectionStart;
        const selectionFrames = await stopFrameSampling(page);

        // Seleciona apenas o primeiro cartão para o gesto de arraste
        await firstCard.click({ position: { x: 64, y: 28 } });
        await expect(firstCard).toHaveAttribute('data-selected', 'true');
        await expect(page.locator('[data-testid^="node-"][data-selected="true"]')).toHaveCount(1);

        // Fecha o painel de propriedades se estiver aberto para não obstruir o quadro
        const closePanelBtn = page.getByRole('button', { name: 'Fechar painel' });
        if ((await closePanelBtn.count()) > 0) {
          await closePanelBtn.click();
        }

        // Garante que o salvamento de viewport do pan/zoom já foi concluído antes de medir o arraste
        await waitForSaved(page, 15_000);

        // 6. Arraste real do cartão e medição do salvamento local subsequente
        const beforeDragBox = await firstCard.boundingBox();
        expect(beforeDragBox).not.toBeNull();
        await watchFirstMove(firstCard);

        await startFrameSampling(page);
        const dragStart = performance.now();
        const startClientX = beforeDragBox!.x + 64;
        const startClientY = beforeDragBox!.y + 28;
        await page.mouse.move(startClientX, startClientY);
        await page.mouse.down();
        await page.mouse.move(startClientX + 120, startClientY + 84, { steps: 10 });
        await page.mouse.up();
        const dragMs = performance.now() - dragStart;
        const saveStart = performance.now();
        const dragFrames = await stopFrameSampling(page);

        const afterDragBox = await firstCard.boundingBox();
        expect(afterDragBox).not.toBeNull();
        expect(
          Math.hypot(afterDragBox!.x - beforeDragBox!.x, afterDragBox!.y - beforeDragBox!.y),
        ).toBeGreaterThan(20);

        // 7. Aguarda a conclusão do salvamento automático disparado pelo arraste
        const pendingOrSaving = page
          .getByRole('status')
          .filter({ hasText: /Alterações pendentes|Salvando…/ });
        await pendingOrSaving.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => {});
        await waitForSaved(page, 25_000);
        const saveMs = performance.now() - saveStart;

        const cpuInfo = os.cpus();
        const userAgent = await page.evaluate(() => navigator.userAgent);
        const browserVersion = context.browser()?.version() ?? null;

        const allGestures = [panFrames, zoomFrames, selectionFrames, dragFrames];
        const report: PerformanceReport = {
          tag: 'f09-performance',
          scale: scenario.totalCards,
          counts: generated.counts,
          environment: {
            cpuModel: cpuInfo[0]?.model?.trim() ?? 'desconhecido',
            cpuCores: cpuInfo.length,
            platform: os.platform(),
            arch: os.arch(),
            memoryMiB: Math.round(os.totalmem() / (1024 * 1024)),
            browserChannel: 'msedge',
            browserVersion,
            userAgent,
            viewport: { width: 1440, height: 900 },
          },
          timingsMs: {
            import: roundMs(importMs),
            opening: roundMs(openingMs),
            pan: roundMs(panMs),
            zoom: roundMs(zoomMs),
            selection: roundMs(selectionMs),
            drag: roundMs(dragMs),
            save: roundMs(saveMs),
          },
          longFrames: {
            totalFrames: allGestures.reduce((sum, item) => sum + item.frames, 0),
            over50ms: allGestures.reduce((sum, item) => sum + item.over50ms, 0),
            over100ms: allGestures.reduce((sum, item) => sum + item.over100ms, 0),
            maxFrameMs: Math.max(...allGestures.map((item) => item.maxFrameMs)),
            byGesture: {
              pan: panFrames,
              zoom: zoomFrames,
              selection: selectionFrames,
              drag: dragFrames,
            },
          },
        };

        const firstMove = { pan: firstPan, drag: await firstMoveMs(firstCard) };
        process.stdout.write(`${JSON.stringify({ ...report, firstMove })}\n`);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
        await rm(profileDir, { recursive: true, force: true });
      }
    });
  }
});
