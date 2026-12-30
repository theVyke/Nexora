export const GRID_STEP = 24
export const SNAP_THRESHOLD = 6

export type SnapRect = {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export type SnapGuide = {
  axis: 'x' | 'y'
  position: number
  start: number
  end: number
}

export type SnapResult = {
  dx: number
  dy: number
  snappedX: boolean
  snappedY: boolean
  guides: SnapGuide[]
}

export type ComputeSnapOptions = {
  movingRect: { x: number; y: number; width: number; height: number }
  otherRects: SnapRect[]
  gridStep?: number
  threshold?: number
  snapToGrid?: boolean
  snapToCards?: boolean
}

type AxisCandidate = {
  delta: number
  distance: number
  priority: number // 0 = cartão, 1 = grade
  guide?: SnapGuide
}

function pickBestCandidate(candidates: AxisCandidate[], threshold: number): AxisCandidate | null {
  let best: AxisCandidate | null = null
  for (const candidate of candidates) {
    if (candidate.distance > threshold) {
      continue
    }
    if (!best) {
      best = candidate
      continue
    }
    // Prioriza alinhamento com cartão sobre grade quando dentro do limiar e próximo
    if (candidate.priority < best.priority && candidate.distance <= best.distance + 1) {
      best = candidate
      continue
    }
    if (candidate.priority === best.priority && candidate.distance < best.distance) {
      best = candidate
      continue
    }
    if (candidate.priority > best.priority && candidate.distance + 1 < best.distance) {
      best = candidate
    }
  }
  return best
}

export function computeBoundingRect(
  rects: Array<{ x: number; y: number; width: number; height: number }>,
): { x: number; y: number; width: number; height: number } | null {
  if (rects.length === 0) {
    return null
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const rect of rects) {
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  }
}

export function snapCoordinateToGrid(value: number, gridStep = GRID_STEP): number {
  const safeStep = gridStep > 0 ? gridStep : GRID_STEP
  const snapped = Math.round(value / safeStep) * safeStep
  return Object.is(snapped, -0) ? 0 : snapped
}

export function computeSnap({
  movingRect,
  otherRects,
  gridStep = GRID_STEP,
  threshold = SNAP_THRESHOLD,
  snapToGrid = true,
  snapToCards = true,
}: ComputeSnapOptions): SnapResult {
  if (!snapToGrid && !snapToCards) {
    return { dx: 0, dy: 0, snappedX: false, snappedY: false, guides: [] }
  }

  const mLeft = movingRect.x
  const mCenterX = movingRect.x + movingRect.width / 2
  const mRight = movingRect.x + movingRect.width
  const mTop = movingRect.y
  const mCenterY = movingRect.y + movingRect.height / 2
  const mBottom = movingRect.y + movingRect.height

  const xCandidates: AxisCandidate[] = []
  const yCandidates: AxisCandidate[] = []

  if (snapToCards) {
    const movingXAnchors = [mLeft, mCenterX, mRight]
    const movingYAnchors = [mTop, mCenterY, mBottom]

    for (const other of otherRects) {
      const oLeft = other.x
      const oCenterX = other.x + other.width / 2
      const oRight = other.x + other.width
      const oTop = other.y
      const oCenterY = other.y + other.height / 2
      const oBottom = other.y + other.height

      const otherXAnchors = [oLeft, oCenterX, oRight]
      const otherYAnchors = [oTop, oCenterY, oBottom]

      for (const mAnchor of movingXAnchors) {
        for (const oAnchor of otherXAnchors) {
          const delta = oAnchor - mAnchor
          const distance = Math.abs(delta)
          if (distance <= threshold) {
            xCandidates.push({
              delta,
              distance,
              priority: 0,
              guide: {
                axis: 'x',
                position: oAnchor,
                start: Math.min(mTop, oTop) - 16,
                end: Math.max(mBottom, oBottom) + 16,
              },
            })
          }
        }
      }

      for (const mAnchor of movingYAnchors) {
        for (const oAnchor of otherYAnchors) {
          const delta = oAnchor - mAnchor
          const distance = Math.abs(delta)
          if (distance <= threshold) {
            yCandidates.push({
              delta,
              distance,
              priority: 0,
              guide: {
                axis: 'y',
                position: oAnchor,
                start: Math.min(mLeft, oLeft) - 16,
                end: Math.max(mRight, oRight) + 16,
              },
            })
          }
        }
      }
    }
  }

  if (snapToGrid && gridStep > 0) {
    const gridX = snapCoordinateToGrid(mLeft, gridStep)
    const dxGrid = gridX - mLeft
    if (Math.abs(dxGrid) <= threshold) {
      xCandidates.push({
        delta: dxGrid,
        distance: Math.abs(dxGrid),
        priority: 1,
      })
    }

    const gridY = snapCoordinateToGrid(mTop, gridStep)
    const dyGrid = gridY - mTop
    if (Math.abs(dyGrid) <= threshold) {
      yCandidates.push({
        delta: dyGrid,
        distance: Math.abs(dyGrid),
        priority: 1,
      })
    }
  }

  const bestX = pickBestCandidate(xCandidates, threshold)
  const bestY = pickBestCandidate(yCandidates, threshold)

  const dx = bestX ? Math.round(bestX.delta * 100) / 100 : 0
  const dy = bestY ? Math.round(bestY.delta * 100) / 100 : 0

  const guides: SnapGuide[] = []
  if (bestX?.guide) {
    let start = Math.min(mTop + dy, bestX.guide.start + 16) - 16
    let end = Math.max(mBottom + dy, bestX.guide.end - 16) + 16
    // Expande a guia para cobrir todos os cartões que também se alinham nesse X
    for (const c of xCandidates) {
      if (c.guide && Math.abs(c.guide.position - bestX.guide.position) <= 0.5) {
        start = Math.min(start, c.guide.start)
        end = Math.max(end, c.guide.end)
      }
    }
    guides.push({ axis: 'x', position: bestX.guide.position, start, end })
  }
  if (bestY?.guide) {
    let start = Math.min(mLeft + dx, bestY.guide.start + 16) - 16
    let end = Math.max(mRight + dx, bestY.guide.end - 16) + 16
    for (const c of yCandidates) {
      if (c.guide && Math.abs(c.guide.position - bestY.guide.position) <= 0.5) {
        start = Math.min(start, c.guide.start)
        end = Math.max(end, c.guide.end)
      }
    }
    guides.push({ axis: 'y', position: bestY.guide.position, start, end })
  }

  return {
    dx,
    dy,
    snappedX: bestX !== null,
    snappedY: bestY !== null,
    guides,
  }
}
