import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { WorkspaceBackup } from '../../src/core/domain/backup';
import type { EdgeRecord, NodeRecord } from '../../src/core/domain/canvas';
import type { PortableImageAsset } from '../../src/core/domain/imageBackup';

type PortableWorkspaceBackup = WorkspaceBackup & {
  images?: PortableImageAsset[];
};

const BASE_TIMESTAMP = 1_766_400_000_000;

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
      errors.push(`console.error: ${msg.text()} ${msg.location().url}`);
    }
  });
  return errors;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc ^= bytes[index]!;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, 'ascii');
  const lengthBytes = Buffer.alloc(4);
  lengthBytes.writeUInt32BE(data.length, 0);
  const crcBytes = Buffer.alloc(4);
  crcBytes.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([lengthBytes, typeBytes, data, crcBytes]);
}

function createSolidPng(
  width: number,
  height: number,
  rgba: readonly [number, number, number, number],
): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 4;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const pixel = rowStart + 1 + x * 4;
      raw[pixel] = rgba[0];
      raw[pixel + 1] = rgba[1];
      raw[pixel + 2] = rgba[2];
      raw[pixel + 3] = rgba[3];
    }
  }

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createPortableImageAsset(
  id: string,
  width: number,
  height: number,
  rgba: readonly [number, number, number, number],
): PortableImageAsset {
  const bytes = createSolidPng(width, height, rgba);
  return {
    id,
    mimeType: 'image/png',
    size: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    data: bytes.toString('base64'),
  };
}

function buildBotanyFixture(): PortableWorkspaceBackup {
  const stamp = BASE_TIMESTAMP;
  const imageAsset = createPortableImageAsset('asset-bot-folha', 16, 12, [45, 106, 79, 255]);

  return {
    format: 'nexora-workspace-backup',
    schemaVersion: 1,
    exportedAt: stamp + 500,
    workspace: {
      id: 'ws-botanica-orig',
      name: 'Caderno de Botânica',
      description: 'Levantamento sintético de espécimes e protocolos de cultivo.',
      tags: [
        { id: 'tag-bot-herbario', name: 'Herbário', color: '#2d6a4f' },
        { id: 'tag-bot-campo', name: 'Campo', color: '#b07d3b' },
      ],
      createdAt: stamp,
      updatedAt: stamp + 200,
    },
    canvases: [
      {
        canvas: {
          id: 'cv-bot-estufa',
          workspaceId: 'ws-botanica-orig',
          parentCanvasId: null,
          name: 'Estufa Principal',
          description: 'Mapa geral das bancadas e amostras prioritárias.',
          viewport: { x: 40, y: 30, zoom: 0.95 },
          tagIds: ['tag-bot-herbario', 'tag-bot-campo'],
          createdAt: stamp,
          updatedAt: stamp + 100,
        },
        groups: [
          {
            id: 'grp-bot-amostras',
            canvasId: 'cv-bot-estufa',
            name: 'Amostras Prioritárias',
            color: '#4c7a67',
            fillOpacity: 0.14,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 50,
          },
        ],
        nodes: [
          {
            id: 'node-bot-nota',
            canvasId: 'cv-bot-estufa',
            groupId: 'grp-bot-amostras',
            type: 'text',
            position: { x: 80, y: 110 },
            width: 260,
            height: 210,
            zIndex: 2,
            style: {
              backgroundColor: '#1f2a24',
              borderColor: '#4c7a67',
              titleColor: '#d8f3dc',
              fillOpacity: 0.75,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 60,
            data: {
              title: 'Protocolo de Rega',
              presentation: 'note',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'heading',
                    attrs: { level: 3 },
                    content: [{ type: 'text', text: 'Ciclo matinal' }],
                  },
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Aplicar ' },
                      { type: 'text', text: 'nebulização leve', marks: [{ type: 'bold' }] },
                      { type: 'text', text: ' conforme o ' },
                      {
                        type: 'text',
                        text: 'guia interno',
                        marks: [{ type: 'link', attrs: { href: 'https://exemplo.nexora.local/rega' } }],
                      },
                      { type: 'text', text: '.' },
                    ],
                  },
                  {
                    type: 'bulletList',
                    content: [
                      {
                        type: 'listItem',
                        content: [
                          {
                            type: 'paragraph',
                            content: [{ type: 'text', text: 'Conferir umidade do substrato.' }],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          },
          {
            id: 'node-bot-forma',
            canvasId: 'cv-bot-estufa',
            groupId: 'grp-bot-amostras',
            type: 'shape',
            position: { x: 520, y: 120 },
            width: 210,
            height: 120,
            zIndex: 3,
            style: {
              backgroundColor: '#3a5a40',
              borderColor: '#a3b18a',
              titleColor: '#f4f7f2',
              fillOpacity: 0.4,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 65,
            data: {
              kind: 'rectangle',
              title: 'Zona de Aclimatação',
            },
          },
          {
            id: 'node-bot-livre',
            canvasId: 'cv-bot-estufa',
            type: 'text',
            position: { x: 80, y: 370 },
            width: 250,
            height: 110,
            zIndex: 4,
            style: {
              titleColor: '#e9c46a',
              fillOpacity: 0,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 70,
            data: {
              title: 'Observação Livre',
              presentation: 'free',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Ventilação cruzada ativa após o meio-dia.' }],
                  },
                ],
              },
            },
          },
          {
            id: 'node-bot-imagem',
            canvasId: 'cv-bot-estufa',
            type: 'image',
            position: { x: 400, y: 330 },
            width: 240,
            height: 210,
            zIndex: 5,
            style: {
              backgroundColor: '#222629',
              borderColor: '#6b9080',
              titleColor: '#edf6f9',
              fillOpacity: 0.85,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 75,
            data: {
              title: 'Lâmina Foliar 01',
              description: 'Amostra cromática sintética preservada como blob PNG.',
              assetId: imageAsset.id,
              pixelWidth: 16,
              pixelHeight: 12,
              detailsVisible: true,
            },
          },
          {
            id: 'node-bot-subcanvas',
            canvasId: 'cv-bot-estufa',
            type: 'subcanvas',
            position: { x: 780, y: 110 },
            width: 250,
            height: 155,
            zIndex: 6,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 80,
            data: {
              title: 'Espécies Nativas',
              targetCanvasId: 'cv-bot-especies',
              description: 'Detalhamento das mudas catalogadas.',
            },
          },
          {
            id: 'node-bot-ref',
            canvasId: 'cv-bot-estufa',
            type: 'reference',
            position: { x: 780, y: 330 },
            width: 250,
            height: 150,
            zIndex: 7,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 85,
            data: {
              title: 'Catálogo Sazonal',
              targetCanvasId: 'cv-bot-catalogo',
              description: 'Atalho para o quadro raiz de calendário.',
            },
          },
        ],
        edges: [
          {
            id: 'edge-bot-manual',
            canvasId: 'cv-bot-estufa',
            source: 'node-bot-nota',
            target: 'node-bot-forma',
            sourceHandle: 'right',
            targetHandle: 'left',
            label: 'desvio-estufa',
            description: 'Trajeto ortogonal ajustado manualmente entre protocolo e bancada.',
            path: 'orthogonal',
            direction: 'forward',
            color: '#c96f32',
            manualRoute: { axis: 'x', position: 430 },
            createdAt: stamp,
            updatedAt: stamp + 90,
          },
          {
            id: 'edge-bot-ref',
            canvasId: 'cv-bot-estufa',
            source: 'node-bot-forma',
            target: 'node-bot-ref',
            sourceHandle: 'right',
            targetHandle: 'left',
            label: 'referencia-sazonal',
            description: 'Relação reversa com o catálogo.',
            path: 'bezier',
            direction: 'reverse',
            color: '#3a7ca5',
            createdAt: stamp,
            updatedAt: stamp + 95,
          },
        ],
      },
      {
        canvas: {
          id: 'cv-bot-especies',
          workspaceId: 'ws-botanica-orig',
          parentCanvasId: 'cv-bot-estufa',
          name: 'Espécies Nativas',
          description: 'Subcanvas dedicado às fichas de campo.',
          viewport: { x: 18, y: 24, zoom: 1.05 },
          tagIds: ['tag-bot-campo'],
          createdAt: stamp,
          updatedAt: stamp + 110,
        },
        groups: [],
        nodes: [
          {
            id: 'node-bot-ficha-filho',
            canvasId: 'cv-bot-especies',
            type: 'text',
            position: { x: 180, y: 160 },
            width: 270,
            height: 160,
            zIndex: 1,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 115,
            data: {
              title: 'Ficha Bromélia',
              presentation: 'note',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Meia-sombra com boa circulação de ar.' }],
                  },
                ],
              },
            },
          },
        ],
        edges: [],
      },
      {
        canvas: {
          id: 'cv-bot-catalogo',
          workspaceId: 'ws-botanica-orig',
          parentCanvasId: null,
          name: 'Catálogo Sazonal',
          description: 'Segundo canvas raiz do projeto de botânica.',
          viewport: { x: 12, y: 16, zoom: 1 },
          tagIds: ['tag-bot-herbario'],
          createdAt: stamp,
          updatedAt: stamp + 120,
        },
        groups: [],
        nodes: [
          {
            id: 'node-bot-ciclo-circulo',
            canvasId: 'cv-bot-catalogo',
            type: 'shape',
            position: { x: 220, y: 170 },
            width: 180,
            height: 180,
            zIndex: 1,
            style: {
              backgroundColor: '#264653',
              borderColor: '#2a9d8f',
              titleColor: '#e9f5f3',
              fillOpacity: 0.6,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 125,
            data: {
              kind: 'circle',
              title: 'Estação Chuvosa',
            },
          },
        ],
        edges: [],
      },
    ],
    images: [imageAsset],
  };
}

function buildCeramicsFixture(): PortableWorkspaceBackup {
  const stamp = BASE_TIMESTAMP + 10_000;
  const imageAsset = createPortableImageAsset('asset-cer-esmalte', 12, 12, [176, 92, 62, 255]);

  return {
    format: 'nexora-workspace-backup',
    schemaVersion: 1,
    exportedAt: stamp + 500,
    workspace: {
      id: 'ws-ceramica-orig',
      name: 'Oficina de Cerâmica',
      description: 'Registro sintético de massas, esmaltes e curvas de queima.',
      tags: [{ id: 'tag-cer-queima', name: 'Queima', color: '#8d5b4c' }],
      createdAt: stamp,
      updatedAt: stamp + 200,
    },
    canvases: [
      {
        canvas: {
          id: 'cv-cer-atelie',
          workspaceId: 'ws-ceramica-orig',
          parentCanvasId: null,
          name: 'Ateliê',
          description: 'Quadro raiz com fluxo de produção cerâmica.',
          viewport: { x: 30, y: 20, zoom: 1 },
          tagIds: ['tag-cer-queima'],
          createdAt: stamp,
          updatedAt: stamp + 100,
        },
        groups: [
          {
            id: 'grp-cer-lote',
            canvasId: 'cv-cer-atelie',
            name: 'Lote Terracota',
            color: '#a45d45',
            fillOpacity: 0.18,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 40,
          },
        ],
        nodes: [
          {
            id: 'node-cer-nota',
            canvasId: 'cv-cer-atelie',
            groupId: 'grp-cer-lote',
            type: 'text',
            position: { x: 110, y: 90 },
            width: 250,
            height: 150,
            zIndex: 2,
            style: {
              backgroundColor: '#2c1e1a',
              borderColor: '#b06b54',
              titleColor: '#f6e4dc',
              fillOpacity: 0.5,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 50,
            data: {
              title: 'Curva de Biscoito',
              presentation: 'note',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Rampa lenta até 960 graus com patamar final.' }],
                  },
                ],
              },
            },
          },
          {
            id: 'node-cer-circulo',
            canvasId: 'cv-cer-atelie',
            groupId: 'grp-cer-lote',
            type: 'shape',
            position: { x: 140, y: 360 },
            width: 170,
            height: 170,
            zIndex: 3,
            style: {
              backgroundColor: '#6d3b2c',
              borderColor: '#d99b82',
              titleColor: '#fff3ee',
              fillOpacity: 0.55,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 55,
            data: {
              kind: 'circle',
              title: 'Forno Elétrico',
            },
          },
          {
            id: 'node-cer-imagem',
            canvasId: 'cv-cer-atelie',
            type: 'image',
            position: { x: 460, y: 100 },
            width: 230,
            height: 200,
            zIndex: 4,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 60,
            data: {
              title: 'Teste de Esmalte Óxido',
              description: 'Placa sintética de cor terracota em PNG.',
              assetId: imageAsset.id,
              pixelWidth: 12,
              pixelHeight: 12,
              detailsVisible: true,
            },
          },
          {
            id: 'node-cer-subcanvas',
            canvasId: 'cv-cer-atelie',
            type: 'subcanvas',
            position: { x: 460, y: 350 },
            width: 250,
            height: 150,
            zIndex: 5,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 65,
            data: {
              title: 'Esmaltes',
              targetCanvasId: 'cv-cer-esmaltes',
            },
          },
        ],
        edges: [
          {
            id: 'edge-cer-manual',
            canvasId: 'cv-cer-atelie',
            source: 'node-cer-nota',
            target: 'node-cer-circulo',
            sourceHandle: 'bottom',
            targetHandle: 'top',
            label: 'sequencia-queima',
            description: 'Desvio horizontal mantido entre preparo e forno.',
            path: 'orthogonal',
            direction: 'none',
            color: '#d48c5c',
            manualRoute: { axis: 'y', position: 300 },
            createdAt: stamp,
            updatedAt: stamp + 70,
          },
        ],
      },
      {
        canvas: {
          id: 'cv-cer-esmaltes',
          workspaceId: 'ws-ceramica-orig',
          parentCanvasId: 'cv-cer-atelie',
          name: 'Esmaltes',
          description: 'Fórmulas de cobertura e retorno para o ateliê.',
          viewport: { x: 20, y: 15, zoom: 1 },
          tagIds: ['tag-cer-queima'],
          createdAt: stamp,
          updatedAt: stamp + 110,
        },
        groups: [],
        nodes: [
          {
            id: 'node-cer-ref-volta',
            canvasId: 'cv-cer-esmaltes',
            type: 'reference',
            position: { x: 200, y: 160 },
            width: 250,
            height: 150,
            zIndex: 1,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 115,
            data: {
              title: 'Ateliê',
              targetCanvasId: 'cv-cer-atelie',
              description: 'Referência cruzada do subcanvas para o quadro raiz.',
            },
          },
        ],
        edges: [],
      },
    ],
    images: [imageAsset],
  };
}

function nodeSemanticKey(node: NodeRecord): string {
  switch (node.type) {
    case 'text':
      return `text:${node.data.presentation}:${node.data.title}`;
    case 'image':
      return `image:${node.data.title}`;
    case 'shape':
      return `shape:${node.data.kind}:${node.data.title}`;
    case 'subcanvas':
      return `subcanvas:${node.data.title}`;
    case 'reference':
      return `reference:${node.data.title}`;
  }
}

function collectAllIds(backup: PortableWorkspaceBackup): Set<string> {
  const ids = new Set<string>([backup.workspace.id]);
  for (const tag of backup.workspace.tags ?? []) {
    ids.add(tag.id);
  }
  for (const snapshot of backup.canvases) {
    ids.add(snapshot.canvas.id);
    for (const group of snapshot.groups) ids.add(group.id);
    for (const node of snapshot.nodes) ids.add(node.id);
    for (const edge of snapshot.edges) ids.add(edge.id);
  }
  for (const image of backup.images ?? []) {
    ids.add(image.id);
  }
  return ids;
}

function assertExportIdentitiesAndIntegrity(
  exported: PortableWorkspaceBackup,
  fixture: PortableWorkspaceBackup,
) {
  expect(exported.format).toBe('nexora-workspace-backup');
  expect(exported.schemaVersion).toBe(1);
  expect(Number.isInteger(exported.exportedAt)).toBe(true);
  expect(exported.exportedAt).toBeGreaterThanOrEqual(0);

  const originalIds = collectAllIds(fixture);
  const exportedIds = collectAllIds(exported);

  expect(exported.workspace.id).not.toBe(fixture.workspace.id);
  for (const exportedId of exportedIds) {
    expect(originalIds.has(exportedId)).toBe(false);
  }

  const workspaceTagIds = new Set((exported.workspace.tags ?? []).map((tag) => tag.id));
  const canvasById = new Map(exported.canvases.map((snapshot) => [snapshot.canvas.id, snapshot.canvas]));
  expect(canvasById.size).toBe(exported.canvases.length);

  const imageById = new Map((exported.images ?? []).map((image) => [image.id, image]));
  expect(imageById.size).toBe((exported.images ?? []).length);
  const referencedAssetIds = new Set<string>();

  for (const { canvas, groups, nodes, edges } of exported.canvases) {
    expect(canvas.workspaceId).toBe(exported.workspace.id);
    if (canvas.parentCanvasId !== null) {
      expect(canvasById.has(canvas.parentCanvasId)).toBe(true);
      expect(canvas.parentCanvasId).not.toBe(canvas.id);
    }
    for (const tagId of canvas.tagIds ?? []) {
      expect(workspaceTagIds.has(tagId)).toBe(true);
    }

    const groupIds = new Set(groups.map((group) => group.id));
    expect(groupIds.size).toBe(groups.length);
    for (const group of groups) {
      expect(group.canvasId).toBe(canvas.id);
    }

    const nodeIds = new Set(nodes.map((node) => node.id));
    expect(nodeIds.size).toBe(nodes.length);
    for (const node of nodes) {
      expect(node.canvasId).toBe(canvas.id);
      if (node.groupId !== undefined) {
        expect(groupIds.has(node.groupId)).toBe(true);
      }
      if (node.type === 'subcanvas') {
        const target = canvasById.get(node.data.targetCanvasId);
        expect(target).toBeDefined();
        expect(target?.parentCanvasId).toBe(canvas.id);
      } else if (node.type === 'reference') {
        const target = canvasById.get(node.data.targetCanvasId);
        expect(target).toBeDefined();
        expect(target?.id).not.toBe(canvas.id);
      } else if (node.type === 'image' && node.data.assetId !== undefined) {
        expect(imageById.has(node.data.assetId)).toBe(true);
        referencedAssetIds.add(node.data.assetId);
      }
    }

    const edgeIds = new Set(edges.map((edge) => edge.id));
    expect(edgeIds.size).toBe(edges.length);
    for (const edge of edges) {
      expect(edge.canvasId).toBe(canvas.id);
      expect(edge.source).not.toBe(edge.target);
      expect(nodeIds.has(edge.source)).toBe(true);
      expect(nodeIds.has(edge.target)).toBe(true);
    }
  }

  expect([...referencedAssetIds].sort()).toEqual([...imageById.keys()].sort());
}

function canonicalizeBackup(backup: PortableWorkspaceBackup) {
  const tagNameById = new Map((backup.workspace.tags ?? []).map((tag) => [tag.id, tag.name]));
  const canvasNameById = new Map(
    backup.canvases.map((snapshot) => [snapshot.canvas.id, snapshot.canvas.name]),
  );
  const imageById = new Map((backup.images ?? []).map((image) => [image.id, image]));

  const canvases = backup.canvases
    .map(({ canvas, groups, nodes, edges }) => {
      const groupNameById = new Map(groups.map((group) => [group.id, group.name]));
      const nodeKeyById = new Map(nodes.map((node) => [node.id, nodeSemanticKey(node)]));

      const canonicalGroups = groups
        .map((group) => ({
          name: group.name,
          color: group.color ?? null,
          fillOpacity: group.fillOpacity ?? null,
          schemaVersion: group.schemaVersion,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

      const canonicalNodes = nodes
        .map((node) => {
          const base = {
            key: nodeSemanticKey(node),
            type: node.type,
            groupName: node.groupId !== undefined ? (groupNameById.get(node.groupId) ?? null) : null,
            position: node.position,
            width: node.width,
            height: node.height,
            zIndex: node.zIndex,
            style: node.style ?? null,
            schemaVersion: node.schemaVersion,
          };

          if (node.type === 'text') {
            return { ...base, data: node.data };
          }
          if (node.type === 'shape') {
            return { ...base, data: node.data };
          }
          if (node.type === 'subcanvas' || node.type === 'reference') {
            return {
              ...base,
              data: {
                title: node.data.title,
                description: node.data.description ?? null,
                targetCanvasName: canvasNameById.get(node.data.targetCanvasId) ?? null,
              },
            };
          }
          const asset = node.data.assetId ? imageById.get(node.data.assetId) : undefined;
          return {
            ...base,
            data: {
              title: node.data.title,
              description: node.data.description,
              src: node.data.src ?? null,
              pixelWidth: node.data.pixelWidth ?? null,
              pixelHeight: node.data.pixelHeight ?? null,
              detailsVisible: node.data.detailsVisible ?? null,
              assetSha256: asset?.sha256 ?? null,
              assetMimeType: asset?.mimeType ?? null,
              assetSize: asset?.size ?? null,
            },
          };
        })
        .sort((a, b) => a.key.localeCompare(b.key, 'pt-BR'));

      const canonicalEdges = edges
        .map((edge: EdgeRecord) => ({
          sourceKey: nodeKeyById.get(edge.source) ?? null,
          targetKey: nodeKeyById.get(edge.target) ?? null,
          sourceHandle: edge.sourceHandle ?? null,
          targetHandle: edge.targetHandle ?? null,
          label: edge.label,
          description: edge.description ?? null,
          path: edge.path,
          direction: edge.direction,
          color: edge.color,
          manualRoute: edge.manualRoute ?? null,
        }))
        .sort((a, b) =>
          `${a.sourceKey}->${a.targetKey}:${a.label}`.localeCompare(
            `${b.sourceKey}->${b.targetKey}:${b.label}`,
            'pt-BR',
          ),
        );

      return {
        name: canvas.name,
        description: canvas.description,
        parentCanvasName:
          canvas.parentCanvasId !== null ? (canvasNameById.get(canvas.parentCanvasId) ?? null) : null,
        viewport: canvas.viewport,
        tagNames: (canvas.tagIds ?? [])
          .map((tagId) => tagNameById.get(tagId) ?? '')
          .sort((a, b) => a.localeCompare(b, 'pt-BR')),
        groups: canonicalGroups,
        nodes: canonicalNodes,
        edges: canonicalEdges,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const images = (backup.images ?? [])
    .map((image) => ({
      mimeType: image.mimeType,
      size: image.size,
      sha256: image.sha256,
      data: image.data,
    }))
    .sort((a, b) => a.sha256.localeCompare(b.sha256));

  return {
    format: backup.format,
    schemaVersion: backup.schemaVersion,
    workspace: {
      name: backup.workspace.name,
      description: backup.workspace.description,
      tags: (backup.workspace.tags ?? [])
        .map((tag) => ({ name: tag.name, color: tag.color }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    },
    canvases,
    images,
  };
}

function projectLink(page: Page, name: string): Locator {
  return page.getByRole('link', { name, exact: true });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function navPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Navegação do projeto' });
}

function canvasTree(page: Page): Locator {
  return page.getByRole('tree', { name: 'Árvore de canvases' });
}

function propertiesPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Propriedades', exact: true });
}

async function openNavPanel(page: Page) {
  if ((await navPanel(page).count()) === 0) {
    await page.getByRole('button', { name: /Abrir painel de navegação/i }).click();
  }
  await expect(navPanel(page)).toBeVisible();
}

async function closeNavPanel(page: Page) {
  if ((await navPanel(page).count()) > 0) {
    await navPanel(page).getByRole('button', { name: 'Fechar painel de navegação' }).click();
    await expect(navPanel(page)).toHaveCount(0);
  }
}

async function importBackupFromDashboard(
  page: Page,
  fileName: string,
  fixture: PortableWorkspaceBackup,
) {
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Importar projeto' }).click(),
  ]);
  await fileChooser.setFiles({
    name: fileName,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture, null, 2), 'utf-8'),
  });

  const dialog = page.getByRole('dialog', { name: 'Importar projeto como nova cópia' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(fixture.workspace.name);
  await expect(dialog).toContainText(`${fixture.canvases.length} canvases`);
  await dialog.getByRole('button', { name: 'Importar como cópia' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(
    page
      .getByRole('status')
      .filter({ hasText: `Projeto "${fixture.workspace.name}" importado como nova cópia.` }),
  ).toBeVisible();
}

async function exportProjectFromDashboard(
  page: Page,
  projectName: string,
): Promise<PortableWorkspaceBackup> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: `Exportar projeto ${projectName}` }).click(),
  ]);
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  const content = await readFile(downloadPath!, 'utf-8');
  return JSON.parse(content) as PortableWorkspaceBackup;
}

async function expectImageDecoded(card: Locator, expectedWidth: number, expectedHeight: number) {
  const img = card.locator('img').first();
  await expect(img).toBeVisible({ timeout: 10_000 });
  await expect
    .poll(() =>
      img.evaluate((el) =>
        el instanceof HTMLImageElement && el.complete
          ? { width: el.naturalWidth, height: el.naturalHeight }
          : { width: 0, height: 0 },
      ),
    )
    .toEqual({ width: expectedWidth, height: expectedHeight });
}

test.describe('F09.6 — Restauração completa de backup e reexportação em contexto limpo', () => {
  test('restaura dois projetos pessoais em contexto limpo, compara conteúdo reexportado e valida dados combinados na interface', async ({
    browser,
  }) => {
    test.setTimeout(120_000);

    const botanyFixture = buildBotanyFixture();
    const ceramicsFixture = buildCeramicsFixture();

    const cleanContext = await browser.newContext({ acceptDownloads: true });
    try {
      const page = await cleanContext.newPage();
      const errors = trackRuntimeErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      // 1. Confirma base pessoal vazia no contexto limpo e importa os dois projetos pessoais.
      await page.goto('/');
      await expect(page.getByText('Crie seu primeiro projeto')).toBeVisible();

      await importBackupFromDashboard(page, 'caderno-de-botanica.json', botanyFixture);
      await importBackupFromDashboard(page, 'oficina-de-ceramica.json', ceramicsFixture);

      // 2. Recarrega o Dashboard para comprovar persistência real no IndexedDB limpo.
      await page.reload();
      await expect(projectLink(page, 'Caderno de Botânica')).toBeVisible();
      await expect(projectLink(page, 'Oficina de Cerâmica')).toBeVisible();
      await expect(projectLink(page, 'Mar de Vidro')).toHaveCount(0);

      // 3. Reexporta ambos os projetos e compara todo o conteúdo real exportado com as fixtures.
      const reexportedBotany = await exportProjectFromDashboard(page, 'Caderno de Botânica');
      const reexportedCeramics = await exportProjectFromDashboard(page, 'Oficina de Cerâmica');

      assertExportIdentitiesAndIntegrity(reexportedBotany, botanyFixture);
      assertExportIdentitiesAndIntegrity(reexportedCeramics, ceramicsFixture);

      // Garante isolamento completo de identidades entre os dois projetos restaurados.
      const botanyExportIds = collectAllIds(reexportedBotany);
      const ceramicsExportIds = collectAllIds(reexportedCeramics);
      for (const id of botanyExportIds) {
        expect(ceramicsExportIds.has(id)).toBe(false);
      }

      expect(canonicalizeBackup(reexportedBotany)).toEqual(canonicalizeBackup(botanyFixture));
      expect(canonicalizeBackup(reexportedCeramics)).toEqual(canonicalizeBackup(ceramicsFixture));

      // 4. Valida Projeto 1 na interface: hierarquia, grupo, estilos, texto, forma, imagem blob,
      //    referência, trajeto manual e persistência após recarga.
      await projectLink(page, 'Caderno de Botânica').click();
      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });

      await openNavPanel(page);
      const botanyTree = canvasTree(page);
      await expect(botanyTree.getByRole('button', { name: 'Estufa Principal' })).toBeVisible();
      await expect(botanyTree.getByRole('button', { name: 'Espécies Nativas' })).toBeVisible();
      await expect(botanyTree.getByRole('button', { name: 'Catálogo Sazonal' })).toBeVisible();
      await botanyTree.getByRole('button', { name: 'Estufa Principal' }).click();
      await closeNavPanel(page);

      await expect(page.locator('.nexora-group-frame').filter({ hasText: 'Amostras Prioritárias' })).toHaveAttribute(
        'data-fill-opacity',
        '14',
      );

      const botanyNote = page.locator('.nexora-note-card').filter({ hasText: 'Protocolo de Rega' });
      await expect(botanyNote).toBeVisible();
      await expect(botanyNote).toHaveAttribute('data-fill-opacity', '75');
      await expect(botanyNote).toContainText('nebulização leve');
      await expect(botanyNote).toContainText('Conferir umidade do substrato.');

      const botanyFreeText = page.locator('.nexora-free-card').filter({ hasText: 'Observação Livre' });
      await expect(botanyFreeText).toBeVisible();
      await expect(botanyFreeText).toContainText('Ventilação cruzada ativa após o meio-dia.');

      const botanyShape = page.locator('.nexora-shape-card[aria-label="Zona de Aclimatação"]');
      await expect(botanyShape).toBeVisible();
      await expect(botanyShape).toHaveAttribute('data-shape-kind', 'rectangle');
      await expect(botanyShape).toHaveAttribute('data-fill-opacity', '40');

      const botanyImage = page.locator('.nexora-image-card').filter({ hasText: 'Lâmina Foliar 01' });
      await expect(botanyImage).toBeVisible();
      await expect(botanyImage).toHaveAttribute('data-uploaded', 'true');
      await expect(botanyImage).toHaveAttribute('data-details', 'true');
      await expectImageDecoded(botanyImage, 16, 12);

      // Confirma conexão ortogonal com desvio manual restaurado no inspetor.
      const manualEdgeLabel = page.locator('.nexora-edge-label').filter({ hasText: 'desvio-estufa' });
      await expect(manualEdgeLabel).toBeVisible();
      await manualEdgeLabel.click();
      const panel = propertiesPanel(page);
      await expect(panel).toBeVisible();
      await expect(panel.getByRole('radio', { name: 'Ortogonal reto' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(panel.getByRole('button', { name: 'Restaurar trajeto automático' })).toBeEnabled();
      await panel.getByRole('button', { name: 'Fechar propriedades' }).click();
      await expect(panel).toHaveCount(0);

      // Navega pelo subcanvas filho e confirma hierarquia e conteúdo interno.
      const subcanvasCard = page.locator('.nexora-subcanvas-card').filter({ hasText: 'Espécies Nativas' });
      await expect(subcanvasCard).toBeVisible();
      await subcanvasCard.dblclick();
      await expect(breadcrumbNav(page).getByText('Espécies Nativas', { exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(breadcrumbNav(page)).toContainText('Estufa Principal');
      await expect(page.getByRole('heading', { name: 'Ficha Bromélia' })).toBeVisible();

      // Volta ao pai e navega pela referência ao segundo canvas raiz.
      await breadcrumbNav(page).getByRole('button', { name: 'Estufa Principal' }).click();
      const referenceCard = page.locator('.nexora-reference-card').filter({ hasText: 'Catálogo Sazonal' });
      await expect(referenceCard).toBeVisible();
      await referenceCard.dblclick();
      await expect(breadcrumbNav(page).getByText('Catálogo Sazonal', { exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(
        page.locator('.nexora-shape-card[aria-label="Estação Chuvosa"]'),
      ).toHaveAttribute('data-shape-kind', 'circle');

      // Recarrega dentro do editor e retorna ao Dashboard.
      await page.reload();
      await expect(breadcrumbNav(page).getByText('Catálogo Sazonal', { exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await breadcrumbNav(page).getByRole('button', { name: 'Caderno de Botânica' }).click();
      await expect(page).toHaveURL(/\/$/);

      // 5. Valida Projeto 2 na interface: isolamento, imagem blob distinta, grupo, forma,
      //    trajeto manual e referência cruzada do subcanvas para o quadro raiz.
      await projectLink(page, 'Oficina de Cerâmica').click();
      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });

      await openNavPanel(page);
      const ceramicsTree = canvasTree(page);
      await expect(ceramicsTree.getByRole('button', { name: 'Ateliê' })).toBeVisible();
      await expect(ceramicsTree.getByRole('button', { name: 'Esmaltes' })).toBeVisible();
      await expect(ceramicsTree.getByRole('button', { name: 'Estufa Principal' })).toHaveCount(0);
      await ceramicsTree.getByRole('button', { name: 'Ateliê' }).click();
      await closeNavPanel(page);

      await expect(page.locator('.nexora-group-frame').filter({ hasText: 'Lote Terracota' })).toHaveAttribute(
        'data-fill-opacity',
        '18',
      );
      await expect(page.locator('.nexora-note-card').filter({ hasText: 'Curva de Biscoito' })).toHaveAttribute(
        'data-fill-opacity',
        '50',
      );
      await expect(page.locator('.nexora-shape-card[aria-label="Forno Elétrico"]')).toHaveAttribute(
        'data-shape-kind',
        'circle',
      );

      const ceramicsImage = page.locator('.nexora-image-card').filter({ hasText: 'Teste de Esmalte Óxido' });
      await expect(ceramicsImage).toBeVisible();
      await expect(ceramicsImage).toHaveAttribute('data-uploaded', 'true');
      await expectImageDecoded(ceramicsImage, 12, 12);

      const ceramicsEdgeLabel = page.locator('.nexora-edge-label').filter({ hasText: 'sequencia-queima' });
      await expect(ceramicsEdgeLabel).toBeVisible();
      await ceramicsEdgeLabel.click();
      await expect(propertiesPanel(page).getByRole('button', { name: 'Restaurar trajeto automático' })).toBeEnabled();
      await propertiesPanel(page).getByRole('button', { name: 'Fechar propriedades' }).click();

      await page.locator('.nexora-subcanvas-card').filter({ hasText: 'Esmaltes' }).dblclick();
      await expect(breadcrumbNav(page).getByText('Esmaltes', { exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await page.locator('.nexora-reference-card').filter({ hasText: 'Ateliê' }).dblclick();
      await expect(breadcrumbNav(page).getByText('Ateliê', { exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );

      expect(errors).toEqual([]);
    } finally {
      await cleanContext.close();
    }
  });
});
