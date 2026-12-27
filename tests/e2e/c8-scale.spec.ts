import { createHash } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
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

type RouteMode = 'automatic' | 'manual';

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

type EnvironmentSnapshot = {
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

type GeneratedGraphBackup = {
  json: string;
  fileName: string;
  projectName: string;
  canvasName: string;
  counts: {
    totalCards: number;
    textCards: number;
    imageCards: number;
    shapeCards: number;
    connections: number;
    manualEdges: number;
    uniqueImageAssets: number;
  };
  firstCardTitle: string;
};

type ScaleRouteReport = {
  tag: 'c8-scale-routes';
  routeMode: RouteMode;
  scale: number;
  counts: GeneratedGraphBackup['counts'];
  environment: EnvironmentSnapshot;
  timingsMs: {
    import: number;
    opening: number;
    pan: number;
    drag: number;
    save: number;
  };
  firstMove: {
    pan: number;
    drag: number;
  };
  longFrames: {
    totalFrames: number;
    over50ms: number;
    over100ms: number;
    maxFrameMs: number;
    byGesture: {
      pan: FrameSampleSummary;
      drag: FrameSampleSummary;
    };
  };
};

type LargeExportReport = {
  tag: 'c8-scale-export';
  scale: number;
  environment: EnvironmentSnapshot;
  png1x: {
    durationMs: number;
    byteLength: number;
    width: number;
    height: number;
    megapixels: number;
  };
  png3xWarning: {
    shown: boolean;
    text: string;
    recoveredTo1x: boolean;
  };
  memoryErrorHandling: {
    errorShown: boolean;
    errorMessage: string;
    recoveredAfterRetry: boolean;
  };
  pdfFit: {
    durationMs: number;
    byteLength: number;
    pages: number;
    legibilityWarningShown: boolean;
  };
  pdfPaginated: {
    durationMs: number;
    byteLength: number;
    pages: number;
    printScalePercent: number;
    preview100PercentPages: number;
  };
  oversizedHandling: {
    warnAt2xShown: boolean;
    blockedAt3xShown: boolean;
    submitDisabledAt3x: boolean;
    reducedScaleRecovered: boolean;
    pdfFallbackEnabled: boolean;
  };
};

type PerfWindow = Window & {
  __nexoraPerfFrames?: {
    running: boolean;
    rafId: number;
    lastTs: number | null;
    deltas: number[];
  };
  __nexoraOrigToBlob?: typeof HTMLCanvasElement.prototype.toBlob;
};

const GRAPH_SCALE = 100;
const BASE_STAMP = 1_735_100_000_000;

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

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  expect(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

/**
 * Gera exatamente o mesmo grafo sintético determinístico de 100 cartões e 73 conexões
 * (topologia compatível com o F09), alternando apenas entre rotas automáticas e manuais.
 */
function buildSynthetic100GraphBackup(routeMode: RouteMode): GeneratedGraphBackup {
  const totalCards = GRAPH_SCALE;
  const suffix = routeMode === 'automatic' ? 'automatico' : 'manual';
  const projectName = `C8 Grafo 100 (${routeMode === 'automatic' ? 'Automático' : 'Manual'})`;
  const canvasName = `Mapa C8 100 ${routeMode === 'automatic' ? 'Automático' : 'Manual'}`;
  const workspaceId = `ws-c8-${suffix}-100`;
  const canvasId = `canvas-c8-${suffix}-100`;

  const imagePool = createPortableImagePool();
  const usedAssetIds = new Set<string>();
  const columns = 10;
  const startX = 160;
  const startY = 120;
  const spacingX = 320;
  const spacingY = 220;

  const nodes: Array<Record<string, unknown>> = [];
  const nodeGeometry = new Map<number, { x: number; y: number; width: number; height: number }>();
  let textCards = 0;
  let imageCards = 0;
  let shapeCards = 0;

  for (let index = 0; index < totalCards; index += 1) {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const id = `c8-card-${index + 1}`;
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
      nodeGeometry.set(index, { x: position.x, y: position.y, width: 240, height: 160 });
      nodes.push({
        id,
        canvasId,
        type: 'image',
        position,
        width: 240,
        height: 160,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: BASE_STAMP,
        updatedAt: BASE_STAMP,
        data: {
          title: `Imagem ${labelNumber}`,
          description: `Registro visual sintético ${labelNumber} para medição C8.`,
          assetId: asset.id,
          pixelWidth: 64,
          pixelHeight: 64,
          detailsVisible: false,
        },
      });
    } else if (isShape) {
      shapeCards += 1;
      const kinds = ['rectangle', 'circle', 'triangle'] as const;
      nodeGeometry.set(index, { x: position.x, y: position.y, width: 220, height: 130 });
      nodes.push({
        id,
        canvasId,
        type: 'shape',
        position,
        width: 220,
        height: 130,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: BASE_STAMP,
        updatedAt: BASE_STAMP,
        data: {
          kind: kinds[shapeCards % kinds.length]!,
          title: `Forma ${labelNumber}`,
        },
      });
    } else {
      textCards += 1;
      nodeGeometry.set(index, { x: position.x, y: position.y, width: 240, height: 140 });
      nodes.push({
        id,
        canvasId,
        type: 'text',
        position,
        width: 240,
        height: 140,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: BASE_STAMP,
        updatedAt: BASE_STAMP,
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
                    text: `Conteúdo sintético ${labelNumber} para comparativo C8 de rotas e exportação.`,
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
  let manualEdges = 0;

  const pushEdge = (
    sourceIndex: number,
    targetIndex: number,
    sourceHandle: 'right' | 'bottom',
    targetHandle: 'left' | 'top',
  ) => {
    if (sourceIndex === targetIndex || sourceIndex >= totalCards || targetIndex >= totalCards) {
      return;
    }
    const source = `c8-card-${sourceIndex + 1}`;
    const target = `c8-card-${targetIndex + 1}`;
    const key = source < target ? `${source}|${target}` : `${target}|${source}`;
    if (edgePairs.has(key)) {
      return;
    }
    edgePairs.add(key);

    const edgeIdx = edges.length;
    const path = edgePaths[edgeIdx % edgePaths.length]!;
    const srcGeo = nodeGeometry.get(sourceIndex)!;
    const tgtGeo = nodeGeometry.get(targetIndex)!;

    const edge: Record<string, unknown> = {
      id: `c8-edge-${edgeIdx + 1}`,
      canvasId,
      source,
      target,
      sourceHandle,
      targetHandle,
      label: '',
      path,
      direction: edgeIdx % 3 === 0 ? 'none' : 'forward',
      color: '#878783',
      createdAt: BASE_STAMP,
      updatedAt: BASE_STAMP,
    };

    if (routeMode === 'manual') {
      if (path === 'orthogonal' || path === 'rounded') {
        const midX = Math.round((srcGeo.x + srcGeo.width + tgtGeo.x) / 2);
        const midY = Math.round((srcGeo.y + srcGeo.height + tgtGeo.y) / 2);
        edge.manualRoute =
          sourceHandle === 'right'
            ? { axis: 'x', position: midX, bends: [{ axis: 'y', position: srcGeo.y + 36 }] }
            : { axis: 'y', position: midY, bends: [{ axis: 'x', position: srcGeo.x + 120 }] };
        manualEdges += 1;
      } else if (path === 'bezier') {
        edge.bezierControls = {
          source: { x: 60, y: -40 },
          target: { x: -60, y: 40 },
        };
        manualEdges += 1;
      }
    }

    edges.push(edge);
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
    exportedAt: BASE_STAMP,
    workspace: {
      id: workspaceId,
      name: projectName,
      description: `Projeto sintético descartável C8 (${routeMode}) com 100 cartões.`,
      createdAt: BASE_STAMP,
      updatedAt: BASE_STAMP,
    },
    canvases: [
      {
        canvas: {
          id: canvasId,
          workspaceId,
          parentCanvasId: null,
          name: canvasName,
          description: `Canvas sintético C8 com 100 cartões (${routeMode}).`,
          viewport: { x: 0, y: 0, zoom: 1 },
          createdAt: BASE_STAMP,
          updatedAt: BASE_STAMP,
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
    fileName: `nexora-c8-100-${suffix}.json`,
    projectName,
    canvasName,
    counts: {
      totalCards,
      textCards,
      imageCards,
      shapeCards,
      connections: edges.length,
      manualEdges,
      uniqueImageAssets: images.length,
    },
    firstCardTitle: 'Cartão 0001',
  };
}

/**
 * Gera uma cena enxuta com dois cartões afastados (~6704 × 3404 px com margem de 32 px):
 * 1× = ~22,8 MP (ok), 2× = ~91,3 MP (aviso > 40 MP), 3× = ~205,4 MP e > 16.384 px (bloqueado).
 */
function buildOversizedCanvasBackup(): {
  json: string;
  fileName: string;
  projectName: string;
  canvasName: string;
} {
  const projectName = 'C8 Cena Limites Exportação';
  const canvasName = 'Quadro Extenso C8';
  const workspaceId = 'ws-c8-oversized';
  const canvasId = 'canvas-c8-oversized';

  const makeNote = (id: string, title: string, x: number, y: number) => ({
    id,
    canvasId,
    type: 'text',
    position: { x, y },
    width: 240,
    height: 140,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: BASE_STAMP,
    updatedAt: BASE_STAMP,
    data: {
      title,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: title }] }],
      },
      presentation: 'note',
    },
  });

  const payload = {
    format: 'nexora-workspace-backup',
    schemaVersion: 1,
    exportedAt: BASE_STAMP,
    workspace: {
      id: workspaceId,
      name: projectName,
      description: 'Cena sintética descartável para validar aviso de memória e bloqueio de tamanho.',
      createdAt: BASE_STAMP,
      updatedAt: BASE_STAMP,
    },
    canvases: [
      {
        canvas: {
          id: canvasId,
          workspaceId,
          parentCanvasId: null,
          name: canvasName,
          description: '',
          viewport: { x: 0, y: 0, zoom: 1 },
          createdAt: BASE_STAMP,
          updatedAt: BASE_STAMP,
        },
        nodes: [
          makeNote('c8-far-1', 'Extremo Superior Esquerdo', 0, 0),
          makeNote('c8-far-2', 'Extremo Inferior Direito', 6400, 3200),
        ],
        edges: [],
        groups: [],
      },
    ],
    images: [],
  };

  return {
    json: JSON.stringify(payload),
    fileName: 'nexora-c8-limites-exportacao.json',
    projectName,
    canvasName,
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

async function watchFirstMove(target: Locator) {
  await target.evaluate((el) => {
    const node = el.closest<HTMLElement>('.react-flow__node, .react-flow__viewport')!;
    const initial = node.style.transform;
    delete node.dataset.firstMoveMs;
    window.addEventListener(
      'pointerdown',
      () => {
        const start = performance.now();
        const observer = new MutationObserver(() => {
          if (node.style.transform === initial) return;
          observer.disconnect();
          node.dataset.firstMoveMs = String(performance.now() - start);
        });
        observer.observe(node, { attributes: true, attributeFilter: ['style'] });
      },
      { once: true, capture: true },
    );
  });
}

async function firstMoveMs(target: Locator): Promise<number> {
  const value = await target.evaluate(
    (el) => el.closest<HTMLElement>('.react-flow__node, .react-flow__viewport')?.dataset.firstMoveMs,
  );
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
      if (!state.running) return;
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
    let over50ms = 0;
    let over100ms = 0;
    let maxFrameMs = 0;
    for (const delta of state.deltas) {
      if (delta > 50) over50ms += 1;
      if (delta > 100) over100ms += 1;
      if (delta > maxFrameMs) maxFrameMs = delta;
    }
    return {
      frames: state.deltas.length,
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
    return { x: matrix.m41, y: matrix.m42, zoom: matrix.a };
  });
}

async function waitForSaved(page: Page, timeout = 25_000) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout });
}

async function collectEnvironment(
  page: Page,
  context: BrowserContext,
): Promise<EnvironmentSnapshot> {
  const cpuInfo = os.cpus();
  const userAgent = await page.evaluate(() => navigator.userAgent);
  return {
    cpuModel: cpuInfo[0]?.model?.trim() ?? 'desconhecido',
    cpuCores: cpuInfo.length,
    platform: os.platform(),
    arch: os.arch(),
    memoryMiB: Math.round(os.totalmem() / (1024 * 1024)),
    browserChannel: 'msedge',
    browserVersion: context.browser()?.version() ?? null,
    userAgent,
    viewport: { width: 1440, height: 900 },
  };
}

async function importBackupAndOpen(
  page: Page,
  backup: { fileName: string; json: string; projectName: string; canvasName: string },
): Promise<{ importMs: number; openingStart: number }> {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Importar projeto' })).toBeVisible({
    timeout: 15_000,
  });

  const importStart = performance.now();
  await chooseImportFile(page, backup.fileName, backup.json);
  const importDialog = page.getByRole('dialog', {
    name: 'Importar projeto como nova cópia',
  });
  await expect(importDialog).toBeVisible({ timeout: 10_000 });
  await importDialog.getByRole('button', { name: 'Importar como cópia' }).click();
  await expect(importDialog).toHaveCount(0, { timeout: 30_000 });

  const projectLink = page.getByRole('link', {
    name: backup.projectName,
    exact: true,
  });
  await expect(projectLink).toBeVisible({ timeout: 15_000 });
  const importMs = performance.now() - importStart;

  const openingStart = performance.now();
  await projectLink.click();
  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 20_000 });
  await expect(
    breadcrumbNav(page).getByText(backup.canvasName, { exact: true }),
  ).toHaveAttribute('aria-current', 'page', { timeout: 15_000 });

  return { importMs, openingStart };
}

test.describe('C8 · Desempenho complementar (rotas automáticas vs manuais) e exportação em escala', () => {
  test.describe.configure({ mode: 'serial' });

  for (const routeMode of ['automatic', 'manual'] as const) {
    const modeLabel = routeMode === 'automatic' ? 'automáticas' : 'manuais';

    test(`mede pan e arraste no mesmo grafo de 100 cartões com rotas ${modeLabel}`, async (
      { baseURL },
      testInfo,
    ) => {
      test.setTimeout(90_000);
      const appBaseURL = baseURL!;
      const profileDir = testInfo.outputPath(`perfil-c8-${routeMode}`);
      const generated = buildSynthetic100GraphBackup(routeMode);

      const context = await openDisposableEdgeProfile(profileDir, appBaseURL);
      try {
        await blockExternalRequests(context);
        const page = await context.newPage();
        const errors = trackRuntimeErrors(page);
        await page.emulateMedia({ reducedMotion: 'reduce' });

        const { importMs, openingStart } = await importBackupAndOpen(page, generated);

        const firstCard = page
          .locator('[data-testid^="node-"]')
          .filter({ hasText: generated.firstCardTitle })
          .first();
        await expect(firstCard).toBeVisible({ timeout: 20_000 });
        await expect(page.locator('.react-flow__node')).toHaveCount(generated.counts.totalCards, {
          timeout: 20_000,
        });
        await expect(page.locator('.react-flow__edge')).toHaveCount(generated.counts.connections, {
          timeout: 20_000,
        });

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

        // 1. Pan real via ferramenta "Mover vista"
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

        // 2. Arraste real do primeiro cartão e conclusão do salvamento automático
        await firstCard.click({ position: { x: 64, y: 28 } });
        await expect(firstCard).toHaveAttribute('data-selected', 'true');

        const closePanelBtn = page.getByRole('button', { name: 'Fechar painel' });
        if ((await closePanelBtn.count()) > 0) {
          await closePanelBtn.click();
        }
        await waitForSaved(page, 15_000);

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
        const firstDrag = await firstMoveMs(firstCard);

        const afterDragBox = await firstCard.boundingBox();
        expect(afterDragBox).not.toBeNull();
        expect(
          Math.hypot(afterDragBox!.x - beforeDragBox!.x, afterDragBox!.y - beforeDragBox!.y),
        ).toBeGreaterThan(20);

        const pendingOrSaving = page
          .getByRole('status')
          .filter({ hasText: /Alterações pendentes|Salvando…/ });
        await pendingOrSaving.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => {});
        await waitForSaved(page, 25_000);
        const saveMs = performance.now() - saveStart;

        const gestures = [panFrames, dragFrames];
        const report: ScaleRouteReport = {
          tag: 'c8-scale-routes',
          routeMode,
          scale: generated.counts.totalCards,
          counts: generated.counts,
          environment: await collectEnvironment(page, context),
          timingsMs: {
            import: roundMs(importMs),
            opening: roundMs(openingMs),
            pan: roundMs(panMs),
            drag: roundMs(dragMs),
            save: roundMs(saveMs),
          },
          firstMove: {
            pan: firstPan,
            drag: firstDrag,
          },
          longFrames: {
            totalFrames: gestures.reduce((sum, item) => sum + item.frames, 0),
            over50ms: gestures.reduce((sum, item) => sum + item.over50ms, 0),
            over100ms: gestures.reduce((sum, item) => sum + item.over100ms, 0),
            maxFrameMs: Math.max(...gestures.map((item) => item.maxFrameMs)),
            byGesture: {
              pan: panFrames,
              drag: dragFrames,
            },
          },
        };

        process.stdout.write(`${JSON.stringify(report)}\n`);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
        await rm(profileDir, { recursive: true, force: true });
      }
    });
  }

  test('mede PNG e PDF em cena de 100 cartões e valida aviso de memória, bloqueio por tamanho e erro de alocação', async (
    { baseURL },
    testInfo,
  ) => {
    test.setTimeout(120_000);
    const appBaseURL = baseURL!;
    const profileDir = testInfo.outputPath('perfil-c8-export');
    const graph100 = buildSynthetic100GraphBackup('automatic');
    const oversized = buildOversizedCanvasBackup();

    const context = await openDisposableEdgeProfile(profileDir, appBaseURL);
    try {
      await blockExternalRequests(context);
      const page = await context.newPage();
      const errors = trackRuntimeErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      // Parte A — Cena de 100 cartões: PNG 1×, aviso de memória em 3×, erro de alocação e PDFs
      await importBackupAndOpen(page, graph100);
      await expect(page.locator('.react-flow__node')).toHaveCount(graph100.counts.totalCards, {
        timeout: 20_000,
      });

      await page.getByTestId('export-open').click();
      const dialog = page.getByTestId('export-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId('export-counts')).toHaveText('100 cartões · 0 grupos · 73 relações');

      // 1. PNG 1× da cena completa de 100 cartões
      const dimsText = await page.getByTestId('export-dimensions').innerText();
      const dimsMatch = dimsText.match(/(\d+)\s*×\s*(\d+)\s*px/);
      expect(dimsMatch).not.toBeNull();
      const previewW = Number(dimsMatch![1]);
      const previewH = Number(dimsMatch![2]);

      const pngStart = performance.now();
      const [dlPng] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('export-submit').click(),
      ]);
      const pngDurationMs = roundMs(performance.now() - pngStart);
      const pngPath = testInfo.outputPath('c8-100-png-1x.png');
      await dlPng.saveAs(pngPath);
      const pngBytes = await readFile(pngPath);
      const pngDims = readPngDimensions(pngBytes);
      expect(pngDims).toEqual({ width: previewW, height: previewH });
      expect(pngBytes.byteLength).toBeGreaterThan(10_000);

      // 2. Aviso de memória em PNG 3× (> 40 MP) e redução rápida para 1×
      await page.getByTestId('export-scale-3x').click();
      const warnBox = page.getByTestId('export-size-warn');
      await expect(warnBox).toBeVisible();
      const warnText = (await warnBox.innerText()).replace(/\s+/g, ' ').trim();
      expect(warnText).toContain('memória');

      await warnBox.getByRole('button', { name: 'Reduzir para 1×' }).click();
      await expect(warnBox).toHaveCount(0);
      await expect(page.getByTestId('export-scale-1x')).toHaveAttribute('aria-checked', 'true');

      // 3. Simulação de falha de alocação/memória no navegador (toBlob retorna null) e recuperação
      await page.evaluate(() => {
        const w = window as PerfWindow;
        w.__nexoraOrigToBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function simulatedMemoryFailure(cb) {
          cb(null);
        };
      });

      await page.getByTestId('export-submit').click();
      const errorBox = page.getByTestId('export-error');
      await expect(errorBox).toBeVisible({ timeout: 15_000 });
      const errorMessage = (await errorBox.innerText()).replace(/\s+/g, ' ').trim();
      expect(errorMessage).toContain('Reduza a escala ou use PDF paginado');

      await page.evaluate(() => {
        const w = window as PerfWindow;
        if (w.__nexoraOrigToBlob) {
          HTMLCanvasElement.prototype.toBlob = w.__nexoraOrigToBlob;
          delete w.__nexoraOrigToBlob;
        }
      });

      const [dlPngRetry] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('export-submit').click(),
      ]);
      const retryPath = testInfo.outputPath('c8-100-png-retry.png');
      await dlPngRetry.saveAs(retryPath);
      await expect(errorBox).toHaveCount(0);

      // 4. PDF ajustado em 1 página (com aviso de legibilidade para quadro grande)
      await page.getByTestId('export-format-pdf').click();
      await page.getByTestId('export-pdf-fit').click();
      const legibilityWarn = dialog.getByText('Quadro grande reduzido para 1 página pode perder legibilidade');
      await expect(legibilityWarn).toBeVisible();

      const pdfFitStart = performance.now();
      const [dlPdfFit] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('export-submit').click(),
      ]);
      const pdfFitDurationMs = roundMs(performance.now() - pdfFitStart);
      const pdfFitPath = testInfo.outputPath('c8-100-pdf-fit.pdf');
      await dlPdfFit.saveAs(pdfFitPath);
      const pdfFitBytes = await readFile(pdfFitPath);
      const pdfFitText = pdfFitBytes.toString('latin1');
      expect(pdfFitText.startsWith('%PDF-1.4\n')).toBe(true);
      expect(pdfFitText).toContain('/Count 1');
      expect(pdfFitText.trimEnd().endsWith('%%EOF')).toBe(true);

      // 5. PDF paginado por escala (registra previsão em 100% e gera em 50% para manter tempo limitado)
      await page.getByTestId('export-pdf-scale').click();
      const pages100Text = await page.getByTestId('export-pages').innerText();
      const pages100Match = pages100Text.match(/^(\d+)\s+página/);
      expect(pages100Match).not.toBeNull();
      const preview100PercentPages = Number(pages100Match![1]);
      expect(preview100PercentPages).toBeGreaterThan(4);

      await page.getByTestId('export-pdf-scale-50').click();
      const pages50Text = await page.getByTestId('export-pages').innerText();
      const pages50Match = pages50Text.match(/^(\d+)\s+página/);
      expect(pages50Match).not.toBeNull();
      const paginatedPages = Number(pages50Match![1]);
      expect(paginatedPages).toBeGreaterThan(1);

      const pdfPagStart = performance.now();
      const [dlPdfPag] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('export-submit').click(),
      ]);
      const pdfPagDurationMs = roundMs(performance.now() - pdfPagStart);
      const pdfPagPath = testInfo.outputPath('c8-100-pdf-paginado.pdf');
      await dlPdfPag.saveAs(pdfPagPath);
      const pdfPagBytes = await readFile(pdfPagPath);
      const pdfPagText = pdfPagBytes.toString('latin1');
      expect(pdfPagText.startsWith('%PDF-1.4\n')).toBe(true);
      expect(pdfPagText).toContain(`/Count ${paginatedPages}`);
      expect(pdfPagText.trimEnd().endsWith('%%EOF')).toBe(true);

      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      // Parte B — Cena extensa: aviso em 2× (> 40 MP), bloqueio em 3× (> 16.384 px / > 120 MP) e fallback
      await expect(page.getByLabel('Salvo localmente')).toBeVisible();
      await importBackupAndOpen(page, oversized);
      await page.getByTestId('export-open').click();
      await expect(dialog).toBeVisible();

      await page.getByTestId('export-scale-2x').click();
      await expect(page.getByTestId('export-size-warn')).toBeVisible();

      await page.getByTestId('export-scale-3x').click();
      const blockedBox = page.getByTestId('export-size-blocked');
      await expect(blockedBox).toBeVisible();
      await expect(blockedBox).toContainText('excede o limite seguro do navegador');
      await expect(page.getByTestId('export-submit')).toBeDisabled();

      await blockedBox.getByRole('button', { name: 'Reduzir para 2×' }).click();
      await expect(blockedBox).toHaveCount(0);
      await expect(page.getByTestId('export-scale-2x')).toHaveAttribute('aria-checked', 'true');

      await page.getByTestId('export-scale-3x').click();
      await expect(blockedBox).toBeVisible();
      await blockedBox.getByRole('button', { name: 'Usar PDF paginado' }).click();
      await expect(page.getByTestId('export-format-pdf')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('export-pdf-scale')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('export-submit')).toBeEnabled();

      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      const report: LargeExportReport = {
        tag: 'c8-scale-export',
        scale: graph100.counts.totalCards,
        environment: await collectEnvironment(page, context),
        png1x: {
          durationMs: pngDurationMs,
          byteLength: pngBytes.byteLength,
          width: pngDims.width,
          height: pngDims.height,
          megapixels: Math.round(((pngDims.width * pngDims.height) / 1_000_000) * 10) / 10,
        },
        png3xWarning: {
          shown: true,
          text: warnText,
          recoveredTo1x: true,
        },
        memoryErrorHandling: {
          errorShown: true,
          errorMessage,
          recoveredAfterRetry: true,
        },
        pdfFit: {
          durationMs: pdfFitDurationMs,
          byteLength: pdfFitBytes.byteLength,
          pages: 1,
          legibilityWarningShown: true,
        },
        pdfPaginated: {
          durationMs: pdfPagDurationMs,
          byteLength: pdfPagBytes.byteLength,
          pages: paginatedPages,
          printScalePercent: 50,
          preview100PercentPages,
        },
        oversizedHandling: {
          warnAt2xShown: true,
          blockedAt3xShown: true,
          submitDisabledAt3x: true,
          reducedScaleRecovered: true,
          pdfFallbackEnabled: true,
        },
      };

      process.stdout.write(`${JSON.stringify(report)}\n`);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await rm(profileDir, { recursive: true, force: true });
    }
  });
});
