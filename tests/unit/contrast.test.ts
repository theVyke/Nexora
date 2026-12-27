import { describe, expect, it } from 'vitest'
import type { Node } from '@xyflow/react'
import {
  richTextDocument,
  type GroupRecord,
  type ImageNodeRecord,
  type ShapeNodeRecord,
  type TextNodeRecord,
} from '../../src/core/domain/canvas'
import {
  AUTO_DARK_BODY,
  AUTO_DARK_TITLE,
  AUTO_LIGHT_BODY,
  AUTO_LIGHT_TITLE,
  WCAG_AA_NORMAL_TEXT,
  chooseAccessibleTextColors,
  compositeOver,
  computeContrastFromFlowNodes,
  computeTextNodeContrast,
  contrastRatio,
  contrastRatioHex,
  groupRecordToBackdropLayer,
  hexToRgb,
  nodeRecordToBackdropLayer,
  relativeLuminance,
  rgbToHex,
} from '../../src/features/board/contrast'

function makeTextNode(overrides: Partial<TextNodeRecord> = {}): TextNodeRecord {
  return {
    id: 'nota-1',
    canvasId: 'canvas-1',
    type: 'text',
    position: { x: 100, y: 100 },
    width: 240,
    height: 120,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Título da nota',
      content: richTextDocument('Corpo de teste'),
      presentation: 'note',
    },
    ...overrides,
  }
}

function makeShapeNode(overrides: Partial<ShapeNodeRecord> = {}): ShapeNodeRecord {
  return {
    id: 'forma-1',
    canvasId: 'canvas-1',
    type: 'shape',
    position: { x: 60, y: 60 },
    width: 360,
    height: 240,
    zIndex: -1,
    style: {
      backgroundColor: '#FFFFFF',
      fillOpacity: 1,
    },
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      kind: 'rectangle',
      title: 'Fundo claro',
    },
    ...overrides,
  }
}

function makeImageNode(overrides: Partial<ImageNodeRecord> = {}): ImageNodeRecord {
  return {
    id: 'imagem-1',
    canvasId: 'canvas-1',
    type: 'image',
    position: { x: 80, y: 80 },
    width: 300,
    height: 200,
    zIndex: -1,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Mapa do porto',
      description: 'Ilustração',
      src: '/cais-velho.jpg',
    },
    ...overrides,
  }
}

describe('contraste automático WCAG 2.2 (M06)', () => {
  it('converte HEX/RGB e calcula luminância e razão de contraste corretamente', () => {
    expect(hexToRgb('#1c1c1b')).toEqual({ r: 28, g: 28, b: 27 })
    expect(rgbToHex({ r: 239, g: 78, b: 3 })).toBe('#EF4E03')
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0, 5)
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5)
    expect(contrastRatioHex('#FFFFFF', '#000000')).toBeCloseTo(21, 2)
    expect(contrastRatioHex('#1C1C1B', '#EF4E03')).toBeGreaterThan(WCAG_AA_NORMAL_TEXT)
  })

  it('compõe cores com opacidade alfa sobre o fundo corretamente', () => {
    const white = { r: 255, g: 255, b: 255 }
    const darkCanvas = { r: 28, g: 28, b: 27 }

    expect(compositeOver(white, 0, darkCanvas)).toEqual(darkCanvas)
    expect(compositeOver(white, 1, darkCanvas)).toEqual(white)
    expect(compositeOver(white, 0.5, darkCanvas)).toEqual({ r: 142, g: 142, b: 141 })
  })

  it('garante contraste mínimo de 4,5:1 para qualquer cor sólida homogênea', () => {
    const swatches = [
      '#1C1C1B',
      '#292929',
      '#F4F3EF',
      '#FFFFFF',
      '#EF4E03',
      '#767676',
      '#777777',
      '#808080',
      '#F5D042',
      '#1D4ED8',
      '#0F766E',
    ]

    for (const hex of swatches) {
      const rgb = hexToRgb(hex)!
      const chosen = chooseAccessibleTextColors(rgb)
      expect(chosen.titleRatio).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT)
      expect(chosen.bodyRatio).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT)
      expect(contrastRatio(hexToRgb(chosen.titleColor)!, rgb)).toBeGreaterThanOrEqual(
        WCAG_AA_NORMAL_TEXT,
      )
      expect(contrastRatio(hexToRgb(chosen.bodyColor)!, rgb)).toBeGreaterThanOrEqual(
        WCAG_AA_NORMAL_TEXT,
      )
    }
  })

  it('calcula 0%, 50% e 100% de preenchimento branco sobre tema escuro', () => {
    const baseRect = { x: 100, y: 100, width: 240, height: 120 }

    const op0 = computeTextNodeContrast({
      node: makeTextNode({ style: { backgroundColor: '#FFFFFF', fillOpacity: 0 } }),
      rect: baseRect,
      zIndex: 5,
      orderIndex: 0,
      layers: [],
      theme: 'dark',
    })
    expect(op0.effectiveBackground).toBe('#1C1C1B')
    expect(op0.tone).toBe('light')
    expect(op0.titleColor).toBe(AUTO_LIGHT_TITLE)
    expect(op0.bodyColor).toBe(AUTO_LIGHT_BODY)
    expect(op0.meetsWcagAa).toBe(true)

    const op50 = computeTextNodeContrast({
      node: makeTextNode({ style: { backgroundColor: '#FFFFFF', fillOpacity: 0.5 } }),
      rect: baseRect,
      zIndex: 5,
      orderIndex: 0,
      layers: [],
      theme: 'dark',
    })
    expect(op50.effectiveBackground).toBe('#8E8E8D')
    expect(op50.tone).toBe('dark')
    expect(op50.titleRatio).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT)
    expect(op50.bodyRatio).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT)
    expect(op50.meetsWcagAa).toBe(true)

    const op100 = computeTextNodeContrast({
      node: makeTextNode({ style: { backgroundColor: '#FFFFFF', fillOpacity: 1 } }),
      rect: baseRect,
      zIndex: 5,
      orderIndex: 0,
      layers: [],
      theme: 'dark',
    })
    expect(op100.effectiveBackground).toBe('#FFFFFF')
    expect(op100.tone).toBe('dark')
    expect(op100.titleColor).toBe(AUTO_DARK_TITLE)
    expect(op100.bodyColor).toBe(AUTO_DARK_BODY)
    expect(op100.meetsWcagAa).toBe(true)
  })

  it('calcula 0%, 50% e 100% de preenchimento escuro sobre tema claro', () => {
    const baseRect = { x: 100, y: 100, width: 240, height: 120 }

    const op0 = computeTextNodeContrast({
      node: makeTextNode({ style: { backgroundColor: '#1C1C1B', fillOpacity: 0 } }),
      rect: baseRect,
      zIndex: 5,
      orderIndex: 0,
      layers: [],
      theme: 'light',
    })
    expect(op0.effectiveBackground).toBe('#F4F3EF')
    expect(op0.tone).toBe('dark')
    expect(op0.titleColor).toBe(AUTO_DARK_TITLE)
    expect(op0.meetsWcagAa).toBe(true)

    const op50 = computeTextNodeContrast({
      node: makeTextNode({ style: { backgroundColor: '#1C1C1B', fillOpacity: 0.5 } }),
      rect: baseRect,
      zIndex: 5,
      orderIndex: 0,
      layers: [],
      theme: 'light',
    })
    expect(op50.effectiveBackground).toBe('#888885')
    expect(op50.titleRatio).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT)
    expect(op50.bodyRatio).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT)
    expect(op50.meetsWcagAa).toBe(true)

    const op100 = computeTextNodeContrast({
      node: makeTextNode({ style: { backgroundColor: '#1C1C1B', fillOpacity: 1 } }),
      rect: baseRect,
      zIndex: 5,
      orderIndex: 0,
      layers: [],
      theme: 'light',
    })
    expect(op100.effectiveBackground).toBe('#1C1C1B')
    expect(op100.tone).toBe('light')
    expect(op100.titleColor).toBe(AUTO_LIGHT_TITLE)
    expect(op100.meetsWcagAa).toBe(true)
  })

  it('recalcula contraste ao alternar tema para nota padrão e texto livre', () => {
    const freeNode = makeTextNode({
      data: {
        title: 'Texto livre',
        content: richTextDocument('Conteúdo'),
        presentation: 'free',
      },
    })
    const rect = { x: 100, y: 100, width: 240, height: 120 }

    const darkRes = computeTextNodeContrast({
      node: freeNode,
      rect,
      zIndex: 5,
      orderIndex: 0,
      layers: [],
      theme: 'dark',
    })
    const lightRes = computeTextNodeContrast({
      node: freeNode,
      rect,
      zIndex: 5,
      orderIndex: 0,
      layers: [],
      theme: 'light',
    })

    expect(darkRes.tone).toBe('light')
    expect(lightRes.tone).toBe('dark')
  })

  it('adapta texto transparente ao ser movido totalmente sobre cartão claro no tema escuro', () => {
    const textNode = makeTextNode({
      style: { fillOpacity: 0 },
      position: { x: 100, y: 100 },
      width: 200,
      height: 100,
    })
    const lightShape = makeShapeNode({
      position: { x: 50, y: 50 },
      width: 320,
      height: 220,
      style: { backgroundColor: '#F5F5F0', fillOpacity: 1 },
    })

    const layer = nodeRecordToBackdropLayer(lightShape, 0, 'dark')
    const result = computeTextNodeContrast({
      node: textNode,
      rect: { x: 100, y: 100, width: 200, height: 100 },
      zIndex: 5,
      orderIndex: 1,
      layers: [layer],
      theme: 'dark',
    })

    expect(result.tone).toBe('dark')
    expect(result.titleColor).toBe(AUTO_DARK_TITLE)
    expect(result.uncertain).toBe(false)
    expect(result.meetsWcagAa).toBe(true)
  })

  it('sinaliza contraste incerto quando cartão transparente cruza fundos opostos', () => {
    const textNode = makeTextNode({
      style: { fillOpacity: 0 },
      position: { x: 200, y: 100 },
      width: 240,
      height: 120,
    })
    const whiteShape = makeShapeNode({
      position: { x: 50, y: 60 },
      width: 260,
      height: 200,
      style: { backgroundColor: '#FFFFFF', fillOpacity: 1 },
    })

    const result = computeTextNodeContrast({
      node: textNode,
      rect: { x: 200, y: 100, width: 240, height: 120 },
      zIndex: 5,
      orderIndex: 1,
      layers: [nodeRecordToBackdropLayer(whiteShape, 0, 'dark')],
      theme: 'dark',
    })

    expect(result.uncertain).toBe(true)
    expect(result.uncertainReason).toBe('mixed-backdrop')
  })

  it('sinaliza contraste incerto sobre imagem quando semitransparente e ignora quando 100% opaco', () => {
    const imageNode = makeImageNode({
      position: { x: 80, y: 80 },
      width: 320,
      height: 220,
    })
    const imageLayer = nodeRecordToBackdropLayer(imageNode, 0, 'dark')

    const semiTransparent = computeTextNodeContrast({
      node: makeTextNode({ style: { backgroundColor: '#292929', fillOpacity: 0.5 } }),
      rect: { x: 100, y: 100, width: 240, height: 120 },
      zIndex: 5,
      orderIndex: 1,
      layers: [imageLayer],
      theme: 'dark',
    })
    expect(semiTransparent.uncertain).toBe(true)
    expect(semiTransparent.uncertainReason).toBe('image-backdrop')

    const opaque = computeTextNodeContrast({
      node: makeTextNode({ style: { backgroundColor: '#292929', fillOpacity: 1 } }),
      rect: { x: 100, y: 100, width: 240, height: 120 },
      zIndex: 5,
      orderIndex: 1,
      layers: [imageLayer],
      theme: 'dark',
    })
    expect(opaque.uncertain).toBe(false)
    expect(opaque.uncertainReason).toBeNull()
  })

  it('não gera falso positivo sobre grupo sutil e respeita override manual completo', () => {
    const group: GroupRecord = {
      id: 'grupo-1',
      canvasId: 'canvas-1',
      name: 'Porto',
      schemaVersion: 1,
      createdAt: 100,
      updatedAt: 100,
    }
    const groupLayer = groupRecordToBackdropLayer(
      group,
      { x: 40, y: 40, width: 400, height: 300 },
      0,
      'dark',
    )

    const overGroup = computeTextNodeContrast({
      node: makeTextNode({ style: { fillOpacity: 0 } }),
      rect: { x: 100, y: 100, width: 240, height: 120 },
      zIndex: 5,
      orderIndex: 1,
      layers: [groupLayer],
      theme: 'dark',
    })
    expect(overGroup.uncertain).toBe(false)
    expect(overGroup.tone).toBe('light')

    const imageLayer = nodeRecordToBackdropLayer(makeImageNode(), 0, 'dark')
    const manualNode = makeTextNode({
      style: {
        fillOpacity: 0,
        titleColor: '#FFEEAA',
        bodyColor: '#FFFFFF',
      } as TextNodeRecord['style'],
    })
    const withManualColors = computeTextNodeContrast({
      node: manualNode,
      rect: { x: 100, y: 100, width: 240, height: 120 },
      zIndex: 5,
      orderIndex: 1,
      layers: [imageLayer],
      theme: 'dark',
    })
    expect(withManualColors.hasManualTitle).toBe(true)
    expect(withManualColors.hasManualBody).toBe(true)
    expect(withManualColors.uncertain).toBe(false)
  })

  it('extrai camadas sobrepostas diretamente de flowNodes do React Flow', () => {
    const textRecord = makeTextNode({
      style: { fillOpacity: 0 },
      position: { x: 100, y: 100 },
      width: 200,
      height: 100,
    })
    const shapeRecord = makeShapeNode({
      position: { x: 60, y: 60 },
      width: 300,
      height: 200,
      style: { backgroundColor: '#FFFDF7', fillOpacity: 1 },
    })

    const flowNodes: Node[] = [
      {
        id: shapeRecord.id,
        type: 'shape',
        position: shapeRecord.position,
        width: shapeRecord.width,
        height: shapeRecord.height,
        zIndex: 4,
        data: { record: shapeRecord },
      },
      {
        id: textRecord.id,
        type: 'text',
        position: textRecord.position,
        width: textRecord.width,
        height: textRecord.height,
        zIndex: 5,
        data: { record: textRecord },
      },
    ]

    const result = computeContrastFromFlowNodes(flowNodes, textRecord, 'dark')
    expect(result.tone).toBe('dark')
    expect(result.titleColor).toBe(AUTO_DARK_TITLE)
    expect(result.uncertain).toBe(false)
  })
})
