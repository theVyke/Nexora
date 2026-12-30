import { useContext, useEffect, useState } from 'react'
import { getBezierPath, getSmoothStepPath, getStraightPath, Position } from '@xyflow/react'
import type {
  CanvasSnapshot,
  ImageNodeRecord,
  NodeRecord,
  RichText,
} from '../../../core/domain/canvas'
import { ImageRepositoryContext, useImageSource } from '../ImageRepository'
import { clampBorderOpacity, resolveEffectiveBorderRadius } from '../nodeStyle'
import { computeGroupBounds } from '../types'
import './SubcanvasPreview.css'

export interface SubcanvasPreviewProps {
  targetCanvasId: string
  title: string
  revision?: number
}

type PreviewLoadState =
  | { status: 'loading'; targetCanvasId: string }
  | { status: 'ready'; targetCanvasId: string; snapshot: CanvasSnapshot }
  | { status: 'empty'; targetCanvasId: string; canvasName: string }
  | { status: 'missing'; targetCanvasId: string; reason: 'not-found' | 'unavailable' }

function truncateLabel(value: string, maxChars: number): string {
  const limit = Math.max(4, maxChars)
  if (value.length <= limit) {
    return value
  }
  return `${value.slice(0, limit - 1)}…`
}

function extractPlainText(node: RichText | undefined, maxLength = 120): string {
  if (!node) {
    return ''
  }
  const parts: string[] = []
  let length = 0

  const visit = (current: RichText, depth: number) => {
    if (length >= maxLength || depth > 8) {
      return
    }
    if (typeof current.text === 'string' && current.text.length > 0) {
      parts.push(current.text)
      length += current.text.length
    }
    if (Array.isArray(current.content)) {
      for (const child of current.content) {
        if (length >= maxLength) {
          break
        }
        visit(child, depth + 1)
      }
      if (current.type === 'paragraph' || current.type === 'heading' || current.type === 'listItem') {
        parts.push(' ')
        length += 1
      }
    }
  }

  visit(node, 0)
  return parts.join('').replace(/\s+/g, ' ').trim()
}

function getEdgeAnchor(node: NodeRecord, handle: string | undefined, fallback: Position) {
  const side = Object.values(Position).find((pos) => pos === handle) ?? fallback
  if (node.type === 'shape' && node.data.kind === 'triangle') {
    const xRatio = side === Position.Left ? 0.25 : side === Position.Right ? 0.75 : 0.5
    const yRatio = side === Position.Top ? 0 : side === Position.Bottom ? 1 : 0.5
    return {
      side,
      x: node.position.x + node.width * xRatio,
      y: node.position.y + node.height * yRatio,
    }
  }
  return {
    side,
    x: node.position.x + node.width * (side === Position.Left ? 0 : side === Position.Right ? 1 : 0.5),
    y: node.position.y + node.height * (side === Position.Top ? 0 : side === Position.Bottom ? 1 : 0.5),
  }
}

function SubcanvasPreviewImageNode({ node }: { node: ImageNodeRecord }) {
  const src = useImageSource(node.data)
  const isUploaded = Boolean(node.data.assetId)
  const showDetails = node.data.detailsVisible !== false
  const title = node.data.title || 'Imagem'
  const fill = node.style?.backgroundColor ?? '#292929'
  const fillOpacity = node.style?.fillOpacity ?? 1
  const stroke = node.style?.borderColor ?? '#484847'
  const strokeOpacity =
    node.style?.borderOpacity !== undefined ? clampBorderOpacity(node.style.borderOpacity) : 1
  const radius = resolveEffectiveBorderRadius(node, 10)
  const innerRadius = Math.max(0, radius - 2)
  const clipId = `subcanvas-preview-img-clip-${node.id}`
  const titleColor = node.style?.titleColor ?? '#fafafa'
  const mediaHeight = showDetails ? Math.max(0, node.height - 56) : node.height
  const preserveAspectRatio = isUploaded ? 'xMidYMid meet' : 'xMidYMid slice'
  const limit = Math.max(4, Math.floor((node.width - 24) / 11))
  const crop = node.data.crop
  const hasCrop = Boolean(crop && crop.width > 0 && crop.height > 0)

  const renderCroppedImage = () => {
    if (!src || !crop || mediaHeight <= 0 || node.width <= 0) {
      return null
    }
    const pixelWidth = node.data.pixelWidth
    const pixelHeight = node.data.pixelHeight
    if (pixelWidth && pixelWidth > 0 && pixelHeight && pixelHeight > 0) {
      const cropX = crop.x * pixelWidth
      const cropY = crop.y * pixelHeight
      const cropW = crop.width * pixelWidth
      const cropH = crop.height * pixelHeight
      const croppedRatio = cropW / cropH
      const boxRatio = node.width / mediaHeight
      const frameWidth = croppedRatio > boxRatio ? node.width : mediaHeight * croppedRatio
      const frameHeight = croppedRatio > boxRatio ? node.width / croppedRatio : mediaHeight
      const frameX = (node.width - frameWidth) / 2
      const frameY = (mediaHeight - frameHeight) / 2

      return (
        <svg
          data-image-crop="true"
          x={frameX}
          y={frameY}
          width={frameWidth}
          height={frameHeight}
          viewBox={`${cropX} ${cropY} ${cropW} ${cropH}`}
          preserveAspectRatio="none"
          overflow="hidden"
        >
          <image href={src} x={0} y={0} width={pixelWidth} height={pixelHeight} preserveAspectRatio="none" />
        </svg>
      )
    }

    return (
      <svg
        data-image-crop="true"
        x={0}
        y={0}
        width={node.width}
        height={mediaHeight}
        viewBox={`${crop.x * 100} ${crop.y * 100} ${crop.width * 100} ${crop.height * 100}`}
        preserveAspectRatio="none"
        overflow="hidden"
      >
        <image href={src} x={0} y={0} width={100} height={100} preserveAspectRatio="none" />
      </svg>
    )
  }

  return (
    <svg x={node.position.x} y={node.position.y} width={node.width} height={node.height}>
      <title>{title}</title>
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width={node.width} height={node.height} rx={radius} />
        </clipPath>
      </defs>
      <rect width="100%" height="100%" rx={radius} fill={fill} fillOpacity={fillOpacity} />
      <g clipPath={`url(#${clipId})`}>
        {src ? (
          hasCrop ? (
            renderCroppedImage()
          ) : (
            <image
              href={src}
              x="0"
              y="0"
              width={node.width}
              height={mediaHeight}
              preserveAspectRatio={preserveAspectRatio}
            />
          )
        ) : (
          <rect
            x="2"
            y="2"
            width={Math.max(0, node.width - 4)}
            height={Math.max(0, mediaHeight - 2)}
            rx={innerRadius}
            fill="#191a1c"
          />
        )}
      </g>
      <rect
        x="2"
        y="2"
        width={Math.max(0, node.width - 4)}
        height={Math.max(0, node.height - 4)}
        rx={radius}
        fill="none"
        stroke={stroke}
        strokeOpacity={strokeOpacity}
        strokeWidth="4"
      />
      {showDetails && (
        <text x="14" y={Math.max(24, node.height - 20)} fontSize="20" fill={titleColor} fontWeight="500">
          {truncateLabel(title, limit)}
        </text>
      )}
    </svg>
  )
}

function renderPreviewNode(node: NodeRecord) {
  if (node.type === 'image') {
    return <SubcanvasPreviewImageNode key={node.id} node={node} />
  }

  if (node.type === 'shape') {
    const isCircle = node.data.kind === 'circle'
    const isTriangle = node.data.kind === 'triangle'
    const shapeTitle = node.data.contentTitle?.trim() ?? ''
    const indexTitle = node.data.title.trim()
    const defaultLabel = isTriangle
      ? 'Triângulo'
      : isCircle
        ? 'Círculo/elipse'
        : 'Retângulo'
    const accessibleTitle = indexTitle || shapeTitle || defaultLabel
    const limit = isTriangle
      ? Math.max(4, Math.floor((node.width * 0.65 - 16) / 11))
      : Math.max(4, Math.floor((node.width - 24) / 11))
    const fill = node.style?.backgroundColor ?? '#292929'
    const fillOpacity = node.style?.fillOpacity ?? 1
    const stroke = node.style?.borderColor ?? '#484847'
    const strokeOpacity =
      node.style?.borderOpacity !== undefined ? clampBorderOpacity(node.style.borderOpacity) : 1
    const radius = resolveEffectiveBorderRadius(node, 10)
    const titleColor = node.style?.titleColor ?? '#fafafa'
    const trianglePoints = `${node.width / 2},2 ${Math.max(2, node.width - 2)},${Math.max(2, node.height - 2)} 2,${Math.max(2, node.height - 2)}`

    return (
      <svg
        key={node.id}
        data-shape-kind={node.data.kind}
        x={node.position.x}
        y={node.position.y}
        width={node.width}
        height={node.height}
      >
        <title>{accessibleTitle}</title>
        {isTriangle ? (
          <polygon
            points={trianglePoints}
            fill={fill}
            fillOpacity={fillOpacity}
            stroke={stroke}
            strokeOpacity={strokeOpacity}
            strokeWidth="4"
            strokeLinejoin="round"
          />
        ) : isCircle ? (
          <ellipse
            cx={node.width / 2}
            cy={node.height / 2}
            rx={Math.max(1, node.width / 2 - 2)}
            ry={Math.max(1, node.height / 2 - 2)}
            fill={fill}
            fillOpacity={fillOpacity}
            stroke={stroke}
            strokeOpacity={strokeOpacity}
            strokeWidth="4"
          />
        ) : (
          <rect
            x="2"
            y="2"
            width={Math.max(1, node.width - 4)}
            height={Math.max(1, node.height - 4)}
            rx={radius}
            fill={fill}
            fillOpacity={fillOpacity}
            stroke={stroke}
            strokeOpacity={strokeOpacity}
            strokeWidth="4"
          />
        )}
        {shapeTitle && (
          <text
            x={node.width / 2}
            y={isTriangle ? node.height * 0.64 : node.height / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="20"
            fill={titleColor}
            fontWeight="500"
          >
            {truncateLabel(shapeTitle, limit)}
          </text>
        )}
      </svg>
    )
  }

  // Cartões de subcanvas e referência internos são renderizados de forma estática (sem recursão).
  if (node.type === 'subcanvas' || node.type === 'reference') {
    const isReference = node.type === 'reference'
    const title = node.data.title || (isReference ? 'Referência' : 'Subcanvas')
    const limit = Math.max(4, Math.floor((node.width - 28) / 11))
    const fill = node.style?.backgroundColor ?? '#292929'
    const fillOpacity = node.style?.fillOpacity ?? 1
    const stroke = node.style?.borderColor ?? '#484847'
    const strokeOpacity =
      node.style?.borderOpacity !== undefined ? clampBorderOpacity(node.style.borderOpacity) : 1
    const radius = resolveEffectiveBorderRadius(node, 10)
    const titleColor = node.style?.titleColor ?? '#fafafa'
    const innerHeight = Math.max(0, node.height - 64)

    return (
      <svg key={node.id} x={node.position.x} y={node.position.y} width={node.width} height={node.height}>
        <title>{title}</title>
        <rect width="100%" height="100%" rx={radius} fill={fill} fillOpacity={fillOpacity} />
        <rect
          x="2"
          y="2"
          width={Math.max(1, node.width - 4)}
          height={Math.max(1, node.height - 4)}
          rx={radius}
          fill="none"
          stroke={stroke}
          strokeOpacity={strokeOpacity}
          strokeWidth="4"
          strokeDasharray={isReference ? '10 6' : undefined}
        />
        {!isReference && innerHeight > 28 && (
          <rect
            x="14"
            y="14"
            width={Math.max(1, node.width - 28)}
            height={innerHeight - 10}
            rx="6"
            fill="#1c1c1b"
            stroke="#3a3a39"
            strokeWidth="2"
          />
        )}
        <text
          x="14"
          y={isReference ? 38 : Math.max(38, node.height - 32)}
          fontSize="20"
          fill={titleColor}
          fontWeight="500"
        >
          {truncateLabel(title, limit)}
        </text>
        <text
          x="14"
          y={isReference ? 64 : Math.max(58, node.height - 12)}
          fontSize="16"
          fill="#ababa7"
        >
          {isReference ? '↗ Referência' : '↗ Subcanvas'}
        </text>
      </svg>
    )
  }

  // Nota estruturada ou texto livre
  const isFree = node.data.presentation === 'free'
  const title = node.data.title.trim() || 'Nota sem título'
  const body = extractPlainText(node.data.content, 80)
  const limit = Math.max(4, Math.floor((node.width - 28) / 11))
  const bodyLimit = Math.max(6, Math.floor((node.width - 28) / 9))
  const fill = isFree ? 'none' : (node.style?.backgroundColor ?? '#292929')
  const fillOpacity = isFree ? 0 : (node.style?.fillOpacity ?? 1)
  const stroke = node.style?.borderColor ?? '#484847'
  const strokeOpacity =
    node.style?.borderOpacity !== undefined ? clampBorderOpacity(node.style.borderOpacity) : 1
  const radius = resolveEffectiveBorderRadius(node, 10)
  const titleColor = isFree ? '#fafafa' : (node.style?.titleColor ?? '#fafafa')

  return (
    <svg key={node.id} x={node.position.x} y={node.position.y} width={node.width} height={node.height}>
      <title>{title}</title>
      {!isFree && <rect width="100%" height="100%" rx={radius} fill={fill} fillOpacity={fillOpacity} />}
      {!isFree && (
        <rect
          x="2"
          y="2"
          width={Math.max(1, node.width - 4)}
          height={Math.max(1, node.height - 4)}
          rx={radius}
          fill="none"
          stroke={stroke}
          strokeOpacity={strokeOpacity}
          strokeWidth="4"
        />
      )}
      <text x="14" y={isFree ? 26 : 38} fontSize="20" fill={titleColor} fontWeight="500">
        {truncateLabel(title, limit)}
      </text>
      {!isFree && body.length > 0 && node.height >= 84 && (
        <text x="14" y="68" fontSize="16" fill="#ababa7">
          {truncateLabel(body, bodyLimit)}
        </text>
      )}
    </svg>
  )
}

export function SubcanvasPreview({ targetCanvasId, title, revision }: SubcanvasPreviewProps) {
  const repository = useContext(ImageRepositoryContext)
  const [state, setState] = useState<PreviewLoadState>(() =>
    repository
      ? { status: 'loading', targetCanvasId }
      : { status: 'missing', targetCanvasId, reason: 'unavailable' },
  )

  useEffect(() => {
    if (!repository) {
      setState({ status: 'missing', targetCanvasId, reason: 'unavailable' })
      return
    }

    let cancelled = false

    setState((current) =>
      current.targetCanvasId === targetCanvasId && current.status !== 'missing'
        ? current
        : { status: 'loading', targetCanvasId },
    )

    const loadChildSnapshot = async () => {
      try {
        const childSnapshot = await repository.getCanvas(targetCanvasId)
        if (cancelled) {
          return
        }
        if (!childSnapshot) {
          setState({ status: 'missing', targetCanvasId, reason: 'not-found' })
          return
        }
        if (childSnapshot.nodes.length === 0) {
          setState({
            status: 'empty',
            targetCanvasId,
            canvasName: childSnapshot.canvas.name || title,
          })
          return
        }
        setState({ status: 'ready', targetCanvasId, snapshot: childSnapshot })
      } catch {
        if (!cancelled) {
          setState({ status: 'missing', targetCanvasId, reason: 'unavailable' })
        }
      }
    }

    void loadChildSnapshot()

    return () => {
      cancelled = true
    }
  }, [repository, targetCanvasId, title, revision])

  const testId = `subcanvas-preview-${targetCanvasId}`

  if (state.status === 'loading') {
    return (
      <div
        className="nexora-subcanvas-preview"
        data-testid={testId}
        data-preview-state="loading"
        aria-label={`Carregando prévia de ${title}`}
      >
        <span className="nexora-subcanvas-preview-state nexora-subcanvas-preview-state--loading">
          Carregando prévia…
        </span>
      </div>
    )
  }

  if (state.status === 'missing') {
    const label =
      state.reason === 'not-found' ? 'Subcanvas não encontrado' : 'Prévia indisponível'
    return (
      <div
        className="nexora-subcanvas-preview"
        data-testid={testId}
        data-preview-state="missing"
      >
        <span className="nexora-subcanvas-preview-state nexora-subcanvas-preview-state--missing">
          {label}
        </span>
      </div>
    )
  }

  if (state.status === 'empty') {
    return (
      <div
        className="nexora-subcanvas-preview"
        data-testid={testId}
        data-preview-state="empty"
      >
        <span className="nexora-subcanvas-preview-state">Subcanvas vazio</span>
      </div>
    )
  }

  const { snapshot } = state
  const { nodes, edges, groups, canvas } = snapshot
  const nodesById = new Map(nodes.map((node) => [node.id, node]))
  const frames = groups.flatMap((group) => {
    const box = computeGroupBounds(group, nodes)
    return box ? [{ group, box }] : []
  })

  const boxes = [
    ...nodes.map((node) => ({
      x: node.position.x,
      y: node.position.y,
      width: node.width,
      height: node.height,
    })),
    ...frames.map((frame) => frame.box),
  ]

  const minX = Math.min(...boxes.map((box) => box.x))
  const minY = Math.min(...boxes.map((box) => box.y))
  const maxX = Math.max(...boxes.map((box) => box.x + box.width))
  const maxY = Math.max(...boxes.map((box) => box.y + box.height))
  const contentWidth = Math.max(120, maxX - minX)
  const contentHeight = Math.max(80, maxY - minY)
  const padding = 24
  const viewBox = `${minX - padding} ${minY - padding} ${contentWidth + padding * 2} ${contentHeight + padding * 2}`
  const sortedNodes = [...nodes].sort((a, b) => a.zIndex - b.zIndex)

  return (
    <div
      className="nexora-subcanvas-preview"
      data-testid={testId}
      data-preview-state="ready"
    >
      <svg
        className="nexora-subcanvas-preview-svg"
        role="img"
        aria-label={`Prévia de ${canvas.name || title}`}
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
      >
        {frames.map(({ group, box }) => {
          const stroke = group.color ?? '#656562'
          const fillOpacity = group.fillOpacity ?? 0.04
          return (
            <g key={group.id}>
              <rect
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                rx="8"
                fill={stroke}
                fillOpacity={fillOpacity}
                stroke={stroke}
                strokeWidth="2.5"
              />
              <text x={box.x + 16} y={box.y + 28} fill="#c2c2bc" fontSize="20" fontWeight="500">
                {group.name}
              </text>
            </g>
          )
        })}

        {edges.map((edge) => {
          const source = nodesById.get(edge.source)
          const target = nodesById.get(edge.target)
          if (!source || !target) {
            return null
          }
          const a = getEdgeAnchor(source, edge.sourceHandle, Position.Right)
          const b = getEdgeAnchor(target, edge.targetHandle, Position.Left)
          const points = {
            sourceX: a.x,
            sourceY: a.y,
            sourcePosition: a.side,
            targetX: b.x,
            targetY: b.y,
            targetPosition: b.side,
          }
          const [path] =
            edge.path === 'straight'
              ? getStraightPath(points)
              : edge.path === 'bezier'
                ? getBezierPath(points)
                : getSmoothStepPath({ ...points, borderRadius: edge.path === 'rounded' ? 8 : 0 })
          return (
            <path
              key={edge.id}
              d={path}
              stroke={edge.color || '#878783'}
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
          )
        })}

        {sortedNodes.map((node) => renderPreviewNode(node))}
      </svg>
    </div>
  )
}
