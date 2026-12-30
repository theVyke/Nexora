import { getBezierPath, getSmoothStepPath, getStraightPath, Position } from '@xyflow/react';
import type { CanvasSnapshot, EdgeRecord, NodeRecord } from '@/core/domain/canvas';
import { useImageSource } from '../board/ImageRepository';
import { sortNodesByLayer } from '../board/cardActions';
import {
  normalizeEdgeLayer,
  resolveAnchorGeometry,
} from '../board/edges/anchorGeometry';
import {
  getEdgeStrokeDasharray,
  getEdgeStrokeLinecap,
  normalizeEdgeStrokeFinish,
  normalizeEdgeStrokeOpacity,
  normalizeEdgeStrokePattern,
  normalizeEdgeStrokeWidth,
  resolveEdgeRenderPath,
} from '../board/edges/edgeStyle';
import { sampleSvgPath } from '../board/edges/labelGeometry';
import { clampBorderOpacity, resolveEffectiveBorderRadius } from '../board/nodeStyle';
import { computeGroupBounds } from '../board/types';

function renderPreviewEdge(
  edge: EdgeRecord,
  byId: Map<string, NodeRecord>,
  groupRectById: Map<string, { x: number; y: number; width: number; height: number }>,
) {
  const resolveEndpoint = (endpointId: string) => {
    const node = byId.get(endpointId);
    if (node) {
      return {
        rect: { x: node.position.x, y: node.position.y, width: node.width, height: node.height },
        kind: node.type === 'shape' ? node.data.kind : ('rectangle' as const),
      };
    }
    const groupRect = groupRectById.get(endpointId);
    if (groupRect) {
      return { rect: groupRect, kind: 'rectangle' as const };
    }
    return null;
  };
  const source = resolveEndpoint(edge.source);
  const target = resolveEndpoint(edge.target);
  if (!source || !target) return null;
  const sourceRect = source.rect;
  const targetRect = target.rect;
  const sourceKind = source.kind;
  const targetKind = target.kind;
  const a = resolveAnchorGeometry({
    kind: sourceKind,
    rect: sourceRect,
    handleId: edge.sourceHandle,
    anchor: edge.sourceAnchor,
    fallbackSide: 'right',
    otherRect: targetRect,
    isSource: true,
  });
  const b = resolveAnchorGeometry({
    kind: targetKind,
    rect: targetRect,
    handleId: edge.targetHandle,
    anchor: edge.targetAnchor,
    fallbackSide: 'left',
    otherRect: sourceRect,
    isSource: false,
  });
  const points = {
    sourceX: a.point.x,
    sourceY: a.point.y,
    sourcePosition: a.position as Position,
    targetX: b.point.x,
    targetY: b.point.y,
    targetPosition: b.position as Position,
  };
  const [basePath] = edge.path === 'straight' ? getStraightPath(points)
    : edge.path === 'bezier' ? getBezierPath(points)
    : getSmoothStepPath({ ...points, borderRadius: edge.path === 'rounded' ? 8 : 0 });
  const strokeWidth = Math.max(2, normalizeEdgeStrokeWidth(edge.strokeWidth));
  const strokeOpacity = normalizeEdgeStrokeOpacity(edge.strokeOpacity);
  const strokePattern = normalizeEdgeStrokePattern(edge.strokePattern);
  const strokeFinish = normalizeEdgeStrokeFinish(edge.strokeFinish);
  const strokeDasharray = getEdgeStrokeDasharray(strokePattern, strokeWidth);
  const strokeLinecap = getEdgeStrokeLinecap(strokePattern);
  const renderPath = strokeFinish === 'hand-drawn'
    ? resolveEdgeRenderPath(edge.id, basePath, sampleSvgPath(basePath), strokeFinish, strokeWidth)
    : basePath;
  return (
    <path
      key={edge.id}
      d={renderPath}
      stroke={edge.color}
      strokeOpacity={strokeOpacity}
      strokeWidth={strokeWidth}
      strokeDasharray={strokeDasharray}
      strokeLinecap={strokeLinecap}
      fill="none"
    />
  );
}

function ImageNodePreview({
  node,
  isFocused,
}: {
  node: Extract<NodeRecord, { type: 'image' }>;
  isFocused: boolean;
}) {
  const src = useImageSource(node.data);
  const isUploaded = Boolean(node.data.assetId);
  const showDetails = node.data.detailsVisible !== false;
  const title = node.data.title || 'Imagem';
  const limit = Math.max(4, Math.floor((node.width - 24) / 10));
  const fill = node.style?.backgroundColor ?? '#292929';
  const fillOpacity = node.style?.fillOpacity ?? 1;
  const stroke = node.style?.borderColor ?? (isFocused ? '#ef4e03' : '#484847');
  const strokeOpacity =
    node.style?.borderOpacity !== undefined ? clampBorderOpacity(node.style.borderOpacity) : 1;
  const radius = resolveEffectiveBorderRadius(node, 10);
  const innerRadius = Math.max(0, radius - 2);
  const clipId = `canvas-preview-img-clip-${node.id}`;
  const titleColor = node.style?.titleColor ?? '#fafafa';
  const mediaHeight = showDetails ? Math.max(0, node.height - 58) : node.height;
  const preserveAspectRatio = isUploaded ? 'xMidYMid meet' : 'xMidYMid slice';
  const crop = node.data.crop;
  const hasCrop = Boolean(crop && crop.width > 0 && crop.height > 0);

  const renderCroppedImage = () => {
    if (!src || !crop || mediaHeight <= 0 || node.width <= 0) {
      return null;
    }
    const pixelWidth = node.data.pixelWidth;
    const pixelHeight = node.data.pixelHeight;
    if (pixelWidth && pixelWidth > 0 && pixelHeight && pixelHeight > 0) {
      const cropX = crop.x * pixelWidth;
      const cropY = crop.y * pixelHeight;
      const cropW = crop.width * pixelWidth;
      const cropH = crop.height * pixelHeight;
      const croppedRatio = cropW / cropH;
      const boxRatio = node.width / mediaHeight;
      const frameWidth = croppedRatio > boxRatio ? node.width : mediaHeight * croppedRatio;
      const frameHeight = croppedRatio > boxRatio ? node.width / croppedRatio : mediaHeight;
      const frameX = (node.width - frameWidth) / 2;
      const frameY = (mediaHeight - frameHeight) / 2;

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
      );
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
    );
  };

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
        <text x="14" y={node.height - 21} fontSize="21" fill={titleColor} fontWeight="500">
          {title.length > limit ? title.slice(0, limit - 1) + '…' : title}
        </text>
      )}
    </svg>
  );
}

export function CanvasPreview({ snapshot }: { snapshot: CanvasSnapshot }) {
  const { nodes, groups, edges, canvas } = snapshot;
  if (!nodes.length) return <div className="canvas-preview">Canvas vazio</div>;
  const byId = new Map(nodes.map(n => [n.id, n]));
  const frames = groups.flatMap(group => {
    const box = computeGroupBounds(group, nodes);
    return box ? [{ group, box }] : [];
  });
  const groupRectById = new Map(frames.map(f => [f.group.id, f.box]));
  const boxes = [...nodes.map(n => ({ ...n.position, width: n.width, height: n.height })),
    ...frames.map(f => f.box)];
  const x = Math.min(...boxes.map(b => b.x));
  const y = Math.min(...boxes.map(b => b.y));
  const w = Math.max(...boxes.map(b => b.x + b.width)) - x;
  const h = Math.max(...boxes.map(b => b.y + b.height)) - y;
  const viewHeight = Math.max(h + 48, 360);
  const focus = nodes.find(n => n.type === 'image') ?? nodes[0];

  return <div className="canvas-preview">
    <svg role="img" aria-label={'Prévia de ' + canvas.name}
      viewBox={[x - 16, y - (viewHeight - h) / 2, w + 32, viewHeight].join(' ')}>
      {frames.map(({ group, box }) => <g key={group.id}>
        <rect {...box} rx="8" fill="none" stroke={group.color ?? '#656562'} strokeWidth="2" />
        <text x={box.x + 18} y={box.y + 31} fill="#c2c2bc" fontSize="22">{group.name}</text>
      </g>)}
      {edges.filter((edge) => normalizeEdgeLayer(edge.layer) === 'behind').map((edge) => renderPreviewEdge(edge, byId, groupRectById))}
      {sortNodesByLayer(nodes).map(n => {
        if (n.type === 'shape') {
          const isCircle = n.data.kind === 'circle';
          const isTriangle = n.data.kind === 'triangle';
          const shapeTitle = n.data.title.trim();
          const defaultLabel = isTriangle
            ? 'Triângulo'
            : isCircle
              ? 'Círculo/elipse'
              : 'Retângulo';
          const accessibleTitle = shapeTitle || defaultLabel;
          const limit = isTriangle
            ? Math.max(4, Math.floor((n.width * 0.65 - 16) / 10))
            : Math.max(4, Math.floor((n.width - 24) / 10));
          const fill = n.style?.backgroundColor ?? '#292929';
          const fillOpacity = n.style?.fillOpacity ?? 1;
          const stroke = n.style?.borderColor ?? (n === focus ? '#ef4e03' : '#484847');
          const strokeOpacity =
            n.style?.borderOpacity !== undefined ? clampBorderOpacity(n.style.borderOpacity) : 1;
          const radius = resolveEffectiveBorderRadius(n, 10);
          const titleColor = n.style?.titleColor ?? '#fafafa';
          const trianglePoints = `${n.width / 2},2 ${Math.max(2, n.width - 2)},${Math.max(2, n.height - 2)} 2,${Math.max(2, n.height - 2)}`;
          return <svg key={n.id} data-shape-kind={n.data.kind} x={n.position.x} y={n.position.y} width={n.width} height={n.height}>
            <title>{accessibleTitle}</title>
            {isTriangle
              ? <polygon points={trianglePoints}
                  fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeOpacity={strokeOpacity} strokeWidth="4" strokeLinejoin="round" />
              : isCircle
                ? <ellipse cx={n.width / 2} cy={n.height / 2}
                    rx={Math.max(1, n.width / 2 - 2)} ry={Math.max(1, n.height / 2 - 2)}
                    fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeOpacity={strokeOpacity} strokeWidth="4" />
                : <rect x="2" y="2" width={Math.max(1, n.width - 4)} height={Math.max(1, n.height - 4)}
                    rx={radius} fill={fill} fillOpacity={fillOpacity} stroke={stroke} strokeOpacity={strokeOpacity} strokeWidth="4" />}
            {shapeTitle && <text x={n.width / 2} y={isTriangle ? n.height * 0.64 : n.height / 2} textAnchor="middle"
              dominantBaseline="central" fontSize="20" fill={titleColor} fontWeight="500">
              {shapeTitle.length > limit ? shapeTitle.slice(0, limit - 1) + '…' : shapeTitle}
            </text>}
          </svg>;
        }
        if (n.type === 'image') {
          return <ImageNodePreview key={n.id} node={n} isFocused={n === focus} />;
        }
        const free = n.type === 'text' && n.data.presentation === 'free';
        const title = n.data.title || 'Nota sem título';
        const limit = Math.max(4, Math.floor((n.width - 24) / 10));
        const fill = free ? 'none' : (n.style?.backgroundColor ?? '#292929');
        const fillOpacity = free ? 0 : (n.style?.fillOpacity ?? 1);
        const stroke = n.style?.borderColor ?? (n === focus ? '#ef4e03' : '#484847');
        const strokeOpacity =
          n.style?.borderOpacity !== undefined ? clampBorderOpacity(n.style.borderOpacity) : 1;
        const radius = resolveEffectiveBorderRadius(n, 10);
        const titleColor = free ? '#fafafa' : (n.style?.titleColor ?? '#fafafa');
        return <svg key={n.id} x={n.position.x} y={n.position.y} width={n.width} height={n.height}>
          <title>{title}</title>
          {!free && <rect width="100%" height="100%" rx={radius} fill={fill} fillOpacity={fillOpacity} />}
          {!free && <rect x="2" y="2" width={n.width - 4} height={n.height - 4} rx={radius} fill="none"
            stroke={stroke} strokeOpacity={strokeOpacity} strokeWidth="4"
            strokeDasharray={n.type === 'reference' ? '9 6' : undefined} />}
          <text x="14" y={free ? 22 : 37} fontSize="21" fill={titleColor} fontWeight="500">
            {title.length > limit ? title.slice(0,limit-1) + '…' : title}
          </text>
          {!free && <foreignObject x="14" y="52" width={n.width - 28} height={Math.max(0,n.height - 64)}>
            <div className="canvas-preview__text" style={{ WebkitLineClamp: Math.max(1, Math.floor((n.height - 64) / 24)) }}>{n.type === 'text' ? n.data.content.content?.flatMap(p => p.content?.map(t => t.text)).join(' ')
              : n.type === 'subcanvas' ? '↗ Subcanvas' : '↗ Referência'}</div>
          </foreignObject>}
        </svg>;
      })}
      {edges.filter((edge) => normalizeEdgeLayer(edge.layer) === 'above').map((edge) => renderPreviewEdge(edge, byId, groupRectById))}
    </svg>
  </div>;
}
