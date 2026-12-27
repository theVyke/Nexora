import { useStore, useViewport } from '@xyflow/react'
import type { ResizePreview } from '../resize'

export function ResizeDimensions({ preview }: { preview: ResizePreview }) {
  const { x, y, zoom } = useViewport()
  const viewportHeight = useStore((state) => state.height)
  const { rect, handle } = preview
  const center = x + (rect.x + rect.width / 2) * zoom
  const top = y + rect.y * zoom
  const bottom = top + rect.height * zoom
  const showAbove = top >= 42 && (handle.includes('n') || bottom + 42 > viewportHeight)
  const position = showAbove ? top - 38 : bottom + 12
  const width = Math.round(rect.width)
  const height = Math.round(rect.height)

  return (
    <div
      className="nexora-resize-dimensions"
      data-testid="resize-dimensions"
      role="group"
      aria-label={`Largura: ${width}, altura: ${height} pixels do canvas`}
      style={{ left: `clamp(8px, ${center - 74}px, 100% - 156px)`, top: `clamp(8px, ${position}px, 100% - 34px)` }}
    >
      <span><small>X</small> {width}</span>
      <span><small>Y</small> {height}</span>
      <small>px</small>
    </div>
  )
}
