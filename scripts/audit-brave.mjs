import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const BRAVE_EXECUTABLE = 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
const VITE_HOST = '127.0.0.1';
const VITE_PORT = 5366;
const TARGET_URL = `http://${VITE_HOST}:${VITE_PORT}/editor`;
const VIEWPORT = { width: 1440, height: 900 };
const EXPECTED_NODES = 6;
const EXPECTED_EDGES = 4;
const FAROL_NODE_ID = 'cartao-farol-do-norte';

const OUTPUT_DIR = path.resolve(ROOT_DIR, 'test-results', 'f03-brave');
const FRAMES_DIR = path.join(OUTPUT_DIR, 'frames');
const MP4_PATH = path.join(OUTPUT_DIR, 'brave-drag-proof.mp4');
const REPORT_PATH = path.join(OUTPUT_DIR, 'audit-report.json');

const FLASH_CHANNEL_THRESHOLD = 4;
const FLASH_MAX_DIFF_THRESHOLD = 12;
const FLASH_CHANGED_PCT_THRESHOLD = 0.5;

function resolveFfmpegPath() {
  const candidates = [
    'ffmpeg',
    'C:/Program Files (x86)/Softwares/FFmpeg/bin/ffmpeg.exe',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe')
      : null,
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ['-version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Tenta próximo candidato
    }
  }
  throw new Error('Executável local do ffmpeg não encontrado no PATH nem nos diretórios padrão.');
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buffer) {
  const signature = buffer.subarray(0, 8);
  const expectedSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!signature.equals(expectedSig)) {
    throw new Error('Assinatura PNG inválida.');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (type === 'IHDR') {
      width = buffer.readUInt32BE(dataStart);
      height = buffer.readUInt32BE(dataStart + 4);
      bitDepth = buffer[dataStart + 8];
      colorType = buffer[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(buffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Formato PNG não suportado para diff (bitDepth=${bitDepth}, colorType=${colorType}).`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const pixels = new Uint8Array(width * height * bpp);

  let inPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = inflated[inPos++];
    const rowStart = y * stride;
    const prevRowStart = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const raw = inflated[inPos++];
      const a = x >= bpp ? pixels[rowStart + x - bpp] : 0;
      const b = y > 0 ? pixels[prevRowStart + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[prevRowStart + x - bpp] : 0;

      let recon = raw;
      if (filter === 1) recon = (raw + a) & 0xff;
      else if (filter === 2) recon = (raw + b) & 0xff;
      else if (filter === 3) recon = (raw + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (raw + paethPredictor(a, b, c)) & 0xff;
      else if (filter !== 0) {
        throw new Error(`Filtro PNG desconhecido: ${filter}`);
      }

      pixels[rowStart + x] = recon;
    }
  }

  return { width, height, bpp, pixels };
}

function analyzeStationaryRegion(currentPng, baselinePng, prevPng, region) {
  const { width, bpp, pixels } = currentPng;
  const basePixels = baselinePng ? baselinePng.pixels : null;
  const prevPixels = prevPng ? prevPng.pixels : null;

  let totalPixels = 0;
  let dotPixels = 0;
  let sumLuma = 0;

  let diffBasePixels = 0;
  let maxDiffBase = 0;
  let sumAbsDiffBase = 0;

  let diffPrevPixels = 0;
  let maxDiffPrev = 0;
  let sumAbsDiffPrev = 0;

  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x; x < region.x + region.width; x++) {
      const idx = (y * width + x) * bpp;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];

      totalPixels++;
      sumLuma += 0.2126 * r + 0.7152 * g + 0.0722 * b;

      // Fundo #1C1C1B (28,28,27), pontos da malha #3A3A38 (58,58,56)
      if (r > 36 || g > 36 || b > 36) {
        dotPixels++;
      }

      if (basePixels) {
        const dr = Math.abs(r - basePixels[idx]);
        const dg = Math.abs(g - basePixels[idx + 1]);
        const db = Math.abs(b - basePixels[idx + 2]);
        const maxCh = Math.max(dr, dg, db);
        sumAbsDiffBase += (dr + dg + db) / 3;
        if (maxCh > maxDiffBase) maxDiffBase = maxCh;
        if (maxCh > FLASH_CHANNEL_THRESHOLD) diffBasePixels++;
      }

      if (prevPixels) {
        const dr = Math.abs(r - prevPixels[idx]);
        const dg = Math.abs(g - prevPixels[idx + 1]);
        const db = Math.abs(b - prevPixels[idx + 2]);
        const maxCh = Math.max(dr, dg, db);
        sumAbsDiffPrev += (dr + dg + db) / 3;
        if (maxCh > maxDiffPrev) maxDiffPrev = maxCh;
        if (maxCh > FLASH_CHANNEL_THRESHOLD) diffPrevPixels++;
      }
    }
  }

  const diffBasePct = totalPixels > 0 ? (diffBasePixels / totalPixels) * 100 : 0;
  const diffPrevPct = totalPixels > 0 ? (diffPrevPixels / totalPixels) * 100 : 0;
  const flashDetected =
    Boolean(baselinePng) &&
    (diffBasePct > FLASH_CHANGED_PCT_THRESHOLD ||
      maxDiffBase >= FLASH_MAX_DIFF_THRESHOLD ||
      diffPrevPct > FLASH_CHANGED_PCT_THRESHOLD ||
      maxDiffPrev >= FLASH_MAX_DIFF_THRESHOLD);

  return {
    totalPixels,
    dotPixels,
    meanLuma: Number((sumLuma / Math.max(totalPixels, 1)).toFixed(3)),
    diffFromBaselinePixels: diffBasePixels,
    diffFromBaselinePct: Number(diffBasePct.toFixed(4)),
    maxDiffFromBaseline: maxDiffBase,
    meanAbsDiffFromBaseline: Number((sumAbsDiffBase / Math.max(totalPixels, 1)).toFixed(4)),
    diffFromPrevPixels: diffPrevPixels,
    diffFromPrevPct: Number(diffPrevPct.toFixed(4)),
    maxDiffFromPrev: maxDiffPrev,
    meanAbsDiffFromPrev: Number((sumAbsDiffPrev / Math.max(totalPixels, 1)).toFixed(4)),
    flashDetected,
  };
}

function rectsOverlap(a, b, margin = 0) {
  return !(
    a.x + a.width + margin <= b.x ||
    b.x + b.width + margin <= a.x ||
    a.y + a.height + margin <= b.y ||
    b.y + b.height + margin <= a.y
  );
}

function minDistancePointToRect(point, rect) {
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width));
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height));
  return Math.hypot(dx, dy);
}

async function selectStationaryRegion(page, plannedPointerPoints) {
  const obstacles = await page.evaluate(() => {
    const selectors = [
      '[data-testid^="node-"]',
      '[data-testid^="group-"]',
      '.react-flow__edge',
      '[data-testid="contextual-bar"]',
      '[role="toolbar"]',
      '[role="navigation"]',
      '[role="status"]',
      'header',
      'button',
    ];
    const boxes = [];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          boxes.push({
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          });
        }
      }
    }
    return boxes;
  });

  const candidates = [
    { name: 'inferior-direito-livre', x: 1240, y: 660, width: 140, height: 140 },
    { name: 'superior-direito-livre', x: 1240, y: 96, width: 140, height: 140 },
    { name: 'inferior-esquerdo-livre', x: 40, y: 660, width: 140, height: 140 },
    { name: 'superior-esquerdo-livre', x: 40, y: 110, width: 140, height: 140 },
    { name: 'centro-topo-livre', x: 640, y: 84, width: 140, height: 110 },
  ];

  let best = null;
  for (const candidate of candidates) {
    const overlapsObstacle = obstacles.some((obs) => rectsOverlap(candidate, obs, 20));
    const minPointerDist = plannedPointerPoints.reduce(
      (min, pt) => Math.min(min, minDistancePointToRect(pt, candidate)),
      Number.POSITIVE_INFINITY,
    );
    if (!overlapsObstacle && minPointerDist >= 220) {
      return { ...candidate, minPointerDist: Number(minPointerDist.toFixed(1)), fallback: false };
    }
    if (!best || (!overlapsObstacle && minPointerDist > best.minPointerDist)) {
      best = { ...candidate, minPointerDist: Number(minPointerDist.toFixed(1)), fallback: true };
    }
  }

  return best ?? { name: 'padrao-inferior-direito', x: 1240, y: 660, width: 140, height: 140, minPointerDist: 0, fallback: true };
}

async function inspectDomFrame(page) {
  return page.evaluate((farolId) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const nodeEls = Array.from(document.querySelectorAll('[data-testid^="node-"]'));
    const nodes = nodeEls.map((el) => {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      const opacity = Number.parseFloat(style.opacity || '1');
      const intersectsViewport =
        rect.right > 0 && rect.left < vw && rect.bottom > 0 && rect.top < vh;
      const visible =
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        opacity > 0.05 &&
        intersectsViewport;
      return {
        testId: el.getAttribute('data-testid') ?? '',
        x: Number(rect.x.toFixed(1)),
        y: Number(rect.y.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1)),
        opacity,
        visible,
      };
    });

    const edgeEls = Array.from(document.querySelectorAll('.react-flow__edge'));
    const edges = edgeEls.map((el) => {
      const pathEl =
        el.querySelector('path.react-flow__edge-path') ??
        el.querySelector('path[d]');
      const d = pathEl?.getAttribute('d') ?? '';
      const rect = (pathEl ?? el).getBoundingClientRect();
      const style = window.getComputedStyle(pathEl ?? el);
      const opacity = Number.parseFloat(style.opacity || '1');
      const visible =
        Boolean(pathEl) &&
        d.trim().length > 0 &&
        (rect.width > 0 || rect.height > 0) &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        opacity > 0.05;
      return {
        id: pathEl?.getAttribute('id') ?? el.getAttribute('data-id') ?? '',
        hasPath: d.trim().length > 0,
        visible,
      };
    });

    const zoomEl = document.querySelector('.nexora-zoom-value, [data-testid="zoom-indicator"]');
    const farol = nodes.find((n) => n.testId === `node-${farolId}`) ?? null;

    return {
      nodeCount: nodes.length,
      visibleNodeCount: nodes.filter((n) => n.visible).length,
      invisibleNodes: nodes.filter((n) => !n.visible).map((n) => n.testId),
      edgeCount: edges.length,
      visibleEdgeCount: edges.filter((e) => e.visible).length,
      invisibleEdges: edges.filter((e) => !e.visible).map((e) => e.id),
      zoomText: zoomEl?.textContent?.trim() ?? '',
      farolPos: farol ? { x: farol.x, y: farol.y } : null,
    };
  }, FAROL_NODE_ID);
}

async function runAudit() {
  if (!fs.existsSync(BRAVE_EXECUTABLE)) {
    throw new Error(`Executável do Brave não encontrado em: ${BRAVE_EXECUTABLE}`);
  }

  const ffmpegPath = resolveFfmpegPath();

  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(FRAMES_DIR, { recursive: true });

  let viteServer = null;
  let browser = null;
  let context = null;

  const runtimeErrors = [];
  const frames = [];

  try {
    viteServer = await createServer({
      root: ROOT_DIR,
      configFile: path.join(ROOT_DIR, 'vite.config.ts'),
      logLevel: 'silent',
      server: {
        host: VITE_HOST,
        port: VITE_PORT,
        strictPort: true,
      },
    });
    await viteServer.listen();

    browser = await chromium.launch({
      executablePath: BRAVE_EXECUTABLE,
      headless: true,
      args: ['--no-first-run', '--no-default-browser-check'],
    });

    const browserVersion = browser.version();

    context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
    });

    const page = await context.newPage();
    page.on('pageerror', (err) => runtimeErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        runtimeErrors.push(`console.error: ${msg.text()}`);
      }
    });

    await page.goto(TARGET_URL, { waitUntil: 'networkidle', timeout: 30_000 });
    await page.getByTestId(`node-${FAROL_NODE_ID}`).waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForTimeout(350);

    const userAgent = await page.evaluate(() => navigator.userAgent);
    const farolLocator = page.getByTestId(`node-${FAROL_NODE_ID}`);
    const initialFarolBox = await farolLocator.boundingBox();
    if (!initialFarolBox) {
      throw new Error('Cartão Farol do Norte não possui boundingBox visível.');
    }

    const startPointer = {
      x: Math.round(initialFarolBox.x + Math.min(100, initialFarolBox.width / 2)),
      y: Math.round(initialFarolBox.y + Math.min(60, initialFarolBox.height / 2)),
    };

    const dragCycles = [
      { name: 'ciclo-1-direita-baixo', dx: 84, dy: 56, steps: 5 },
      { name: 'ciclo-2-esquerda-baixo', dx: -116, dy: 44, steps: 5 },
      { name: 'ciclo-3-retorno-cima', dx: 32, dy: -100, steps: 5 },
    ];

    const plannedPoints = [startPointer];
    let simX = startPointer.x;
    let simY = startPointer.y;
    for (const cycle of dragCycles) {
      for (let i = 1; i <= cycle.steps; i++) {
        plannedPoints.push({
          x: Math.round(simX + (cycle.dx * i) / cycle.steps),
          y: Math.round(simY + (cycle.dy * i) / cycle.steps),
        });
      }
      simX += cycle.dx;
      simY += cycle.dy;
    }

    const stationaryRegion = await selectStationaryRegion(page, plannedPoints);

    let frameIndex = 0;
    let baselinePng = null;
    let prevPng = null;

    async function captureFrame(label, phase) {
      frameIndex++;
      const fileName = `frame-${String(frameIndex).padStart(4, '0')}.png`;
      const filePath = path.join(FRAMES_DIR, fileName);

      const dom = await inspectDomFrame(page);
      const pngBuffer = await page.screenshot({ type: 'png' });
      fs.writeFileSync(filePath, pngBuffer);

      const decoded = decodePng(pngBuffer);
      const regionStats = analyzeStationaryRegion(decoded, baselinePng, prevPng, stationaryRegion);

      if (!baselinePng) {
        baselinePng = decoded;
      }
      prevPng = decoded;

      frames.push({
        index: frameIndex,
        file: fileName,
        label,
        phase,
        dom,
        regionStats,
      });
    }

    // Posiciona o cursor sobre o Farol antes do baseline para não alterar distância ao soltar
    await page.mouse.move(startPointer.x, startPointer.y);
    await page.waitForTimeout(120);
    await captureFrame('baseline-1', 'baseline');
    await page.waitForTimeout(80);
    await captureFrame('baseline-2', 'baseline');

    let currentX = startPointer.x;
    let currentY = startPointer.y;
    const cycleSummaries = [];

    for (const cycle of dragCycles) {
      const beforeBox = await farolLocator.boundingBox();
      if (!beforeBox) {
        throw new Error(`Farol do Norte desapareceu antes do ${cycle.name}.`);
      }

      const grabX = Math.round(beforeBox.x + Math.min(100, beforeBox.width / 2));
      const grabY = Math.round(beforeBox.y + Math.min(60, beforeBox.height / 2));
      currentX = grabX;
      currentY = grabY;

      await page.mouse.move(currentX, currentY);
      await page.mouse.down();
      // Ultrapassa limiar de ativação do arraste do React Flow
      await page.mouse.move(currentX + 5, currentY);

      for (let step = 1; step <= cycle.steps; step++) {
        const nextX = Math.round(grabX + (cycle.dx * step) / cycle.steps);
        const nextY = Math.round(grabY + (cycle.dy * step) / cycle.steps);
        await page.mouse.move(nextX, nextY, { steps: 3 });
        currentX = nextX;
        currentY = nextY;
        await captureFrame(`${cycle.name}-passo-${step}`, 'drag');
      }

      await page.mouse.up();
      await captureFrame(`${cycle.name}-soltar`, 'post-drop');
      await page.waitForTimeout(120);
      await captureFrame(`${cycle.name}-repouso-120ms`, 'post-drop');
      await page.waitForTimeout(200);
      await captureFrame(`${cycle.name}-repouso-320ms`, 'post-drop');

      const afterBox = await farolLocator.boundingBox();
      cycleSummaries.push({
        cycle: cycle.name,
        before: { x: Number(beforeBox.x.toFixed(1)), y: Number(beforeBox.y.toFixed(1)) },
        after: afterBox
          ? { x: Number(afterBox.x.toFixed(1)), y: Number(afterBox.y.toFixed(1)) }
          : null,
        movedPx: afterBox
          ? Number(Math.hypot(afterBox.x - beforeBox.x, afterBox.y - beforeBox.y).toFixed(1))
          : 0,
      });
    }

    // Gera prova MP4 via ffmpeg local
    execFileSync(
      ffmpegPath,
      [
        '-y',
        '-framerate',
        '8',
        '-i',
        path.join(FRAMES_DIR, 'frame-%04d.png'),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        MP4_PATH,
      ],
      { stdio: 'pipe' },
    );

    if (!fs.existsSync(MP4_PATH) || fs.statSync(MP4_PATH).size === 0) {
      throw new Error('Falha ao gerar vídeo MP4 de prova via ffmpeg.');
    }

    // Remove frames intermediários após gerar o MP4 de prova
    fs.rmSync(FRAMES_DIR, { recursive: true, force: true });

    const invalidNodeFrames = frames.filter(
      (f) => f.dom.nodeCount !== EXPECTED_NODES || f.dom.visibleNodeCount !== EXPECTED_NODES,
    );
    const invalidEdgeFrames = frames.filter(
      (f) => f.dom.edgeCount !== EXPECTED_EDGES || f.dom.visibleEdgeCount !== EXPECTED_EDGES,
    );
    const non100ZoomFrames = frames.filter((f) => f.dom.zoomText !== '100%');
    const flashFrames = frames.filter((f) => f.regionStats.flashDetected);
    const maxDiffFromBaseline = Math.max(...frames.map((f) => f.regionStats.maxDiffFromBaseline));
    const maxDiffFromPrev = Math.max(...frames.map((f) => f.regionStats.maxDiffFromPrev));
    const minDotPixels = Math.min(...frames.map((f) => f.regionStats.dotPixels));
    const allCyclesMoved = cycleSummaries.every((c) => c.movedPx >= 20);

    const passed =
      invalidNodeFrames.length === 0 &&
      invalidEdgeFrames.length === 0 &&
      non100ZoomFrames.length === 0 &&
      flashFrames.length === 0 &&
      runtimeErrors.length === 0 &&
      minDotPixels > 0 &&
      allCyclesMoved;

    const report = {
      status: passed ? 'APROVADO' : 'ATENCAO',
      timestamp: new Date().toISOString(),
      environment: {
        braveExecutable: BRAVE_EXECUTABLE,
        browserVersion,
        userAgent,
        ffmpegPath,
        viteUrl: TARGET_URL,
        viewport: VIEWPORT,
        zoomExpected: '100%',
      },
      proofVideo: {
        path: MP4_PATH,
        sizeBytes: fs.statSync(MP4_PATH).size,
        frameCount: frames.length,
        fps: 8,
      },
      stationaryDotRegion: stationaryRegion,
      counts: {
        totalFrames: frames.length,
        expectedNodes: EXPECTED_NODES,
        expectedEdges: EXPECTED_EDGES,
        invalidNodeFrames: invalidNodeFrames.length,
        invalidEdgeFrames: invalidEdgeFrames.length,
        non100ZoomFrames: non100ZoomFrames.length,
        flashFrames: flashFrames.length,
        runtimeErrors: runtimeErrors.length,
        minDotPixelsInRegion: minDotPixels,
        maxChannelDiffFromBaseline: maxDiffFromBaseline,
        maxChannelDiffFromPrev: maxDiffFromPrev,
      },
      dragCycles: cycleSummaries,
      runtimeErrors,
      flashFrameDetails: flashFrames.map((f) => ({
        index: f.index,
        label: f.label,
        phase: f.phase,
        regionStats: f.regionStats,
      })),
      frames,
    };

    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf-8');

    console.log('=== Auditoria F03.5 (Brave Headless) ===');
    console.log(`Status: ${report.status}`);
    console.log(`Executável Brave: ${BRAVE_EXECUTABLE}`);
    console.log(`Versão Brave/Chromium: ${browserVersion}`);
    console.log(`URL local: ${TARGET_URL} (${VIEWPORT.width}x${VIEWPORT.height} @ 100%)`);
    console.log(`Frames capturados: ${frames.length} (${dragCycles.length} ciclos de arraste em Farol do Norte)`);
    console.log(`Nós visíveis (esperado ${EXPECTED_NODES}): falhas=${invalidNodeFrames.length}`);
    console.log(`Conexões visíveis (esperado ${EXPECTED_EDGES}): falhas=${invalidEdgeFrames.length}`);
    console.log(`Zoom != 100%: ${non100ZoomFrames.length}`);
    console.log(
      `Região estacionária dos pontos (${stationaryRegion.name}): x=${stationaryRegion.x}, y=${stationaryRegion.y}, ${stationaryRegion.width}x${stationaryRegion.height}, distMinCursor=${stationaryRegion.minPointerDist}px, pontosDetectados>=${minDotPixels}`,
    );
    console.log(
      `Flashes detectados: ${flashFrames.length} (maxDiffBaseline=${maxDiffFromBaseline}, maxDiffPrev=${maxDiffFromPrev})`,
    );
    console.log(`Erros de runtime/console: ${runtimeErrors.length}`);
    console.log(`Ciclos de arraste: ${cycleSummaries.map((c) => `${c.cycle}=${c.movedPx}px`).join(' | ')}`);
    console.log(`Prova MP4: ${MP4_PATH} (${report.proofVideo.sizeBytes} bytes)`);
    console.log(`Relatório JSON: ${REPORT_PATH}`);

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (viteServer) {
      await viteServer.close().catch(() => {});
    }
  }
}

runAudit().catch((err) => {
  console.error('Erro na auditoria F03.5 (Brave):', err);
  process.exit(1);
});
