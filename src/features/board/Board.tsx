import '@xyflow/react/dist/style.css'
import './board.css'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  useUpdateNodeInternals,
  type Connection,
  type EdgeChange,
  type NodeChange,
  type OnNodeDrag,
  type Viewport as FlowViewport,
} from '@xyflow/react'
import type { JSONContent } from '@tiptap/react'
import {
  richTextDocument,
  type CanvasSnapshot,
  type EdgeAnchor,
  type EdgeRecord,
  type GroupPadding,
  type GroupRecord,
  type NodeRecord,
  type NodeStyle,
  type Position,
  type ReferenceCard,
  type ShapeNodeRecord,
  type TextNodeRecord,
  type LinkTargetKind,
  type TextAlignment,
  type TitleMark,
} from '../../core/domain/canvas'
import {
  buildProjectLinkTargetIndex,
  convertEdgeToCardLink,
  extractMentionTargetsFromRichText,
  formatCanvasPath,
  getNodeDisplayName,
  listNodeLinkTargetOptions,
  preserveCardLinksOnDeletedEdges,
  removeCardLinkById,
  resolveCardLinks,
  resolveReferenceTarget,
  syncMentionCardLinks,
  upsertCardLink,
  type LinkTargetOption,
  type ProjectLinkTargetIndex,
} from '../../core/domain/cardLinks'
import { CardLinkDialog, ConnectionInspector, type EdgeStyle } from '../relations'
import { Toolbar, type Tool } from '../tools/Toolbar'
import { reconnectEndpoint } from './edges/reconnect'
import { translateRoutes } from './edges/routeTranslation'
import { GroupControls } from './GroupControls'
import {
  applyGroupDragMembership,
  computeGroupResizePadding,
  computeProportionalGroupScale,
  moveGroup,
  resizeGroupFrame,
  resolveGroupDragMembership,
  scaleGroup,
  type GroupDragMembershipResolution,
} from './groupActions'
import { ShapeTool, buildDefaultFlowRect, type ShapeKind, type ShapeRect } from './ShapeTool'
import {
  extractImageFilesFromDataTransfer,
  extractWebImageUrlsFromDataTransfer,
  hasPotentialWebImageDrag,
  isEditableEventTarget,
  useImageInsertion,
} from './useImageInsertion'
import { MinimapControl, ZoomControls } from './overlays/BoardControls'
import { ConfirmDeleteCardDialog } from './overlays/ConfirmDeleteCardDialog'
import { ConfirmDeleteSubcanvasDialog } from './overlays/ConfirmDeleteSubcanvasDialog'
import { ConfirmImageBatchDialog, RemoteImageErrorDialog } from './overlays/ImageImportDialogs'
import { InsertMenu, type InsertMenuAction } from './overlays/InsertMenu'
import { Magnet } from 'lucide-react'
import { NodeInspector } from './overlays/NodeInspector'
import { EdgeBatchStylePanel, NodeBatchStylePanel } from './overlays/BatchStylePanel'
import { ResizeDimensions } from './overlays/ResizeDimensions'
import {
  canDeleteNode,
  canDuplicateNode,
  deleteCardInSnapshot,
  duplicateCardInSnapshot,
  getNodeLayerBounds,
  isDemoSnapshot,
  reorderNodeLayerInSnapshot,
  sortNodesByLayer,
  SUBCANVAS_DUPLICATE_NOTICE,
  type LayerOrderAction,
} from './cardActions'
import {
  computeBoundingRect,
  computeSnap,
  GRID_STEP,
  type SnapGuide,
} from './snapping'
import {
  getDefaultEdgeAnchorMode,
  getDefaultEdgePath,
  getGroupDragMembership,
  isSnapEnabled,
  setConfirmDeletion,
  setSnapEnabled,
  shouldConfirmDeletion,
  shouldOpenPropertiesOnSelection,
  getGlobalDefaultStyles,
  setGlobalDefaultStyle,
} from '../settings/editorPreferences'
import {
  areEdgeLabelTypographiesEqual,
  cleanEdgeLabelTypography,
  normalizeEdgeStrokeFinish,
  normalizeEdgeStrokeOpacity,
} from './edges/edgeStyle'
import {
  applyEdgeStyleBatch,
  applyExtractedNodeStyle,
  applyNodeStyleBatch,
  applyPresetToNewNode,
  areNodeStylesEqual,
  extractNodeStyle,
  isHomogeneousNodeSelection,
  normalizeNodeStyle,
  resolveScopedDefaultStyle,
  supportsNodeProperties,
  toNodeStylePreset,
  type EdgeStyleBatchPatch,
  type ExtractedNodeStyle,
  type NodeStyleBatchPatch,
  type StyleDefaultScope,
} from './nodeStyle'
import { setCopiedNodeStyle, useCopiedNodeStyle } from './styleClipboard'
import {
  EXPANDED_NOTE_DEFAULT_HEIGHT,
  TITLE_ONLY_DEFAULT_HEIGHT,
  getTextDescriptionState,
  isTextDescriptionCollapsed,
  withTextDescriptionState,
  type TextDescriptionState,
} from './progressiveNotes'
import {
  computeNumericResize,
  computeResizedRect,
  getResizeLimits,
  type NodeRect,
  type ResizeHandle,
  type ResizeLimits,
  type ResizePreview,
} from './resize'
import {
  extractPlainText,
  isRichTextEmpty,
  toggleTaskItemAtIndex,
  type ResolvedMentionTarget,
} from './richText'
import {
  areImageCropsEqual,
  chooseHandlesBetween,
  computeGroupBounds,
  computeImageMediaHeight,
  getHandleAnchorPosition,
  getImageEffectiveRatio,
  getImageExtendedData,
  getNodeLabel,
  IMAGE_DETAILS_PREVIEW_MAX_HEIGHT,
  isGroupNodeId,
  jsonContentToRichText,
  normalizeImageCrop,
  resolveGroupPadding,
  fromGroupFlowId,
  toGroupFlowId,
  type BoardEdge as BoardEdgeType,
  type BoardNode,
  type BoardProps,
  type ConnectState,
  type ImageNodeExtendedData,
  type NodeInteractionCallbacks,
} from './types'

import { edgeTypes, nodeTypes } from './flowTypes'
import { computeNodeHandles, shouldVirtualizeBoard } from './virtualization'
import { ExportDialog } from '../export/ExportDialog'
import { FileOutput as ExportIcon } from 'lucide-react'

type CachedContentNode = {
  node: BoardNode
  record: NodeRecord
  height: number
  selected: boolean
  draggable: boolean
  zIndex: number
  isDraft: boolean
  isCompactText: boolean
  virtualized: boolean
  callbacks: NodeInteractionCallbacks
}

const MIN_ZOOM = 0.2
const MAX_ZOOM = 2.5
const ZOOM_STEP = 0.1

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true
  }
  return target.isContentEditable || target.closest('[contenteditable="true"]') !== null
}

function escapeSelector(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

const DRAFT_NOTE_WIDTH = 260

function prefersReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset.reducedMotion === 'true') return true
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function BoardCanvas({
  snapshot,
  initialSelection,
  locateRequest,
  onCommit,
  onBackup,
  onViewport,
  onNavigate,
  onNavigateCardLink,
  onInsert,
  onSelect,
  subcanvasNames,
  onDeleteSubcanvas,
  projectDefaultStyles,
  onSaveProjectDefaultStyle,
  linkTargetIndex,
}: BoardProps) {
  const reactFlow = useReactFlow<BoardNode, BoardEdgeType>()
  const updateNodeInternals = useUpdateNodeInternals()
  const boardRef = useRef<HTMLDivElement>(null)
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const snapshotNodesById = useMemo(() => {
    const map = new Map<string, NodeRecord>()
    for (const node of snapshot.nodes) {
      map.set(node.id, node)
    }
    return map
  }, [snapshot.nodes])
  const snapshotNodesByIdRef = useRef(snapshotNodesById)
  snapshotNodesByIdRef.current = snapshotNodesById
  const contentNodeCacheRef = useRef<Map<string, CachedContentNode>>(new Map())
  const connectPreviewActiveRef = useRef(false)
  const pointerClientRef = useRef<Position | null>(null)
  const lastInitialSelectionRef = useRef<string | null>(initialSelection)
  const noticeTimerRef = useRef<number | null>(null)
  const targetZoomRef = useRef<number | null>(null)
  const zoomSeqRef = useRef(0)

  const [tool, setTool] = useState<Tool>('select')
  const [spacePanning, setSpacePanning] = useState(false)
  const [minimapOpen, setMinimapOpen] = useState(false)
  const exportTrigger = useRef<HTMLButtonElement>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const exportOpenRef = useRef(false)
  exportOpenRef.current = exportOpen
  const [zoom, setZoom] = useState<number>(snapshot.canvas.viewport.zoom)
  const bloomRef = useRef<HTMLDivElement>(null)
  const pointerFrame = useRef<number | null>(null)
  useEffect(() => () => {
    if (pointerFrame.current !== null) cancelAnimationFrame(pointerFrame.current)
    pointerFrame.current = null
  }, [])

  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>(() =>
    initialSelection && snapshot.nodes.some((n) => n.id === initialSelection) ? [initialSelection] : [],
  )
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(() =>
    initialSelection && snapshot.edges.some((e) => e.id === initialSelection) ? initialSelection : null,
  )
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>(() =>
    initialSelection && snapshot.edges.some((e) => e.id === initialSelection) ? [initialSelection] : [],
  )
  const copiedNodeStyle = useCopiedNodeStyle()
  const [styleBrush, setStyleBrush] = useState<ExtractedNodeStyle | null>(null)
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(() =>
    initialSelection && snapshot.groups.some((g) => g.id === initialSelection)
      ? initialSelection
      : null,
  )
  const selectedNodeIdsRef = useRef<string[]>(selectedNodeIds)
  selectedNodeIdsRef.current = selectedNodeIds
  const preClickSelectionRef = useRef<string[] | null>(null)
  const lastLocateSeqRef = useRef<number | null>(null)

  const [heights, setHeights] = useState<Record<string, number>>({})
  const [dragPositions, setDragPositions] = useState<Record<string, Position>>({})
  const [snapEnabled, setSnapEnabledState] = useState<boolean>(() =>
    isSnapEnabled(isDemoSnapshot(snapshot)),
  )
  const snapEnabledRef = useRef<boolean>(snapEnabled)
  snapEnabledRef.current = snapEnabled
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([])
  const snappedDragPositionsRef = useRef<Map<string, Position> | null>(null)
  const heightsRef = useRef<Record<string, number>>(heights)
  heightsRef.current = heights
  const [groupDragPreview, setGroupDragPreview] = useState<{
    groupId: string
    delta: Position
  } | null>(null)
  const [groupStylePreview, setGroupStylePreview] = useState<{
    groupId: string
    patch: Partial<Pick<GroupRecord, 'name' | 'color' | 'fillOpacity'>>
  } | null>(null)
  const [groupResizePreview, setGroupResizePreview] = useState<{
    groupId: string
    padding: GroupPadding
    members?: Record<string, NodeRect>
  } | null>(null)
  const groupResizeSessionRef = useRef<{
    groupId: string
    handle: ResizeHandle
    pointerId: number
    targetElement: HTMLElement | null
    startClientX: number
    startClientY: number
    startBounds: NodeRect
    startPadding: GroupPadding
    startMembers: NodeRecord[]
    cleanup: () => void
  } | null>(null)
  const [groupDropPreview, setGroupDropPreview] = useState<GroupDragMembershipResolution | null>(null)
  const groupDropPreviewRef = useRef<GroupDragMembershipResolution | null>(null)
  const groupDragSessionRef = useRef<{
    groupId: string
    pointerId: number
    targetElement: HTMLElement | null
    startClientX: number
    startClientY: number
    delta: Position
    cleanup: () => void
  } | null>(null)
  const [resizePreview, setResizePreview] = useState<ResizePreview | null>(null)
  const resizeSessionRef = useRef<{
    nodeId: string
    handle: ResizeHandle
    pointerId: number
    targetElement: HTMLElement | null
    startRect: NodeRect
    limits: ResizeLimits
    cleanup: () => void
  } | null>(null)
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null)
  const [editingInitialFocus, setEditingInitialFocus] = useState<'title' | 'body'>('title')
  const [editingDescriptionState, setEditingDescriptionState] = useState<
    TextDescriptionState | undefined
  >(undefined)
  const [revealedSearchMatch, setRevealedSearchMatch] = useState<{
    nodeId: string
    query: string
  } | null>(null)
  const [draftNode, setDraftNode] = useState<TextNodeRecord | null>(null)
  const [connectState, setConnectState] = useState<ConnectState | null>(null)
  connectPreviewActiveRef.current = tool === 'connect' && connectState !== null
  const [insertMenu, setInsertMenu] = useState<{ screen: Position; flow: Position } | null>(null)
  const [pendingCardLinkPoint, setPendingCardLinkPoint] = useState<Position | null>(null)

  const effectiveLinkIndex = useMemo<ProjectLinkTargetIndex>(() => {
    if (linkTargetIndex) {
      return linkTargetIndex
    }
    return buildProjectLinkTargetIndex([snapshot.canvas], [snapshot])
  }, [linkTargetIndex, snapshot])

  const allLinkTargetOptions = useMemo(
    () => listNodeLinkTargetOptions(effectiveLinkIndex, { includeGroups: true }),
    [effectiveLinkIndex],
  )

  const resolveNodeLinksCallback = useCallback(
    (node: NodeRecord) => resolveCardLinks(node.cardLinks, effectiveLinkIndex),
    [effectiveLinkIndex],
  )

  const resolveReferenceTargetCallback = useCallback(
    (node: ReferenceCard) => resolveReferenceTarget(node, effectiveLinkIndex),
    [effectiveLinkIndex],
  )

  const getMentionTargetOptionsCallback = useCallback(
    (excludeNodeId: string) =>
      allLinkTargetOptions.filter(
        (option) => option.targetKind !== 'node' || option.targetId !== excludeNodeId,
      ),
    [allLinkTargetOptions],
  )

  const resolveMentionTargetCallback = useCallback(
    (
      targetKind: LinkTargetKind,
      targetId: string,
      targetCanvasId: string,
      fallbackLabel?: string,
    ): ResolvedMentionTarget => {
      if (targetKind === 'node') {
        const targetNode = effectiveLinkIndex.nodesById.get(targetId)
        if (targetNode) {
          return {
            targetKind,
            targetId,
            targetCanvasId: targetNode.canvasId,
            displayName: getNodeDisplayName(targetNode),
            path: formatCanvasPath(targetNode.canvasId, effectiveLinkIndex.canvasesById),
            available: true,
          }
        }
      } else if (targetKind === 'group') {
        const targetGroup = effectiveLinkIndex.groupsById.get(targetId)
        if (targetGroup) {
          return {
            targetKind,
            targetId,
            targetCanvasId: targetGroup.canvasId,
            displayName: targetGroup.name,
            path: formatCanvasPath(targetGroup.canvasId, effectiveLinkIndex.canvasesById),
            available: true,
          }
        }
      }
      return {
        targetKind,
        targetId,
        targetCanvasId,
        displayName: fallbackLabel?.trim() || 'Destino indisponível',
        path: formatCanvasPath(targetCanvasId, effectiveLinkIndex.canvasesById),
        available: false,
      }
    },
    [effectiveLinkIndex],
  )

  const handleToggleTaskItem = useCallback(
    (nodeId: string, taskIndex: number, nextChecked: boolean) => {
      const current = snapshotRef.current
      const existing = current.nodes.find((node) => node.id === nodeId)
      if (!existing) return
      const now = Date.now()
      let changed = false

      const nextNodes = current.nodes.map((node) => {
        if (node.id !== nodeId) return node
        if (node.type === 'text') {
          const nextContent = toggleTaskItemAtIndex(node.data.content, taskIndex, nextChecked)
          if (nextContent === node.data.content) return node
          changed = true
          return { ...node, updatedAt: now, data: { ...node.data, content: nextContent } }
        }
        if (node.type === 'shape' && node.data.content) {
          const nextContent = toggleTaskItemAtIndex(node.data.content, taskIndex, nextChecked)
          if (nextContent === node.data.content) return node
          changed = true
          return { ...node, updatedAt: now, data: { ...node.data, content: nextContent } }
        }
        if (node.type === 'image' && node.data.caption) {
          const nextCaption = toggleTaskItemAtIndex(node.data.caption, taskIndex, nextChecked)
          if (nextCaption === node.data.caption) return node
          changed = true
          return { ...node, updatedAt: now, data: { ...node.data, caption: nextCaption } }
        }
        return node
      })

      if (!changed) return
      onCommit({
        ...current,
        nodes: nextNodes,
      })
    },
    [onCommit],
  )

  const handleOpenCardLinkNavigation = useCallback(
    (
      sourceNodeId: string,
      targetCanvasId: string,
      targetId: string,
      targetKind: LinkTargetKind = 'node',
    ) => {
      if (onNavigateCardLink) {
        onNavigateCardLink(sourceNodeId, targetCanvasId, targetId, targetKind)
        return
      }
      if (targetCanvasId === snapshotRef.current.canvas.id) {
        if (targetKind === 'group') {
          const targetGroup = snapshotRef.current.groups.find((group) => group.id === targetId)
          if (!targetGroup) return
          const bounds = computeGroupBounds(targetGroup, snapshotRef.current.nodes)
          selectGroup(targetGroup.id)
          if (bounds) {
            const currentZoom = reactFlow.getViewport().zoom || 1
            void reactFlow.setCenter(
              bounds.x + bounds.width / 2,
              bounds.y + bounds.height / 2,
              { zoom: currentZoom, duration: prefersReducedMotion() ? 0 : 220 },
            )
          }
          return
        }
        const targetNode = snapshotRef.current.nodes.find((node) => node.id === targetId)
        if (!targetNode) return
        selectSingleNode(targetNode.id)
        const currentZoom = reactFlow.getViewport().zoom || 1
        void reactFlow.setCenter(
          targetNode.position.x + targetNode.width / 2,
          targetNode.position.y + targetNode.height / 2,
          { zoom: currentZoom, duration: prefersReducedMotion() ? 0 : 220 },
        )
        return
      }
      navigateToCanvas(targetCanvasId, sourceNodeId)
    },
    [onNavigateCardLink, reactFlow],
  )
  const [shapeAnchor, setShapeAnchor] = useState<{ screen: Position; flow: Position } | null>(null)
  const [pendingDeleteNodeId, setPendingDeleteNodeId] = useState<string | null>(null)
  const [pendingDeleteSubcanvasId, setPendingDeleteSubcanvasId] = useState<string | null>(null)
  const [propertiesOpen, setPropertiesOpen] = useState(false)
  const [propertiesSide, setPropertiesSide] = useState<'left' | 'right'>('right')
  const [borderPreview, setBorderPreview] = useState<{
    nodeId: string
    color: string
  } | null>(null)
  const [nodeStylePreview, setNodeStylePreview] = useState<{
    nodeId: string
    patch: Partial<NodeStyle>
  } | null>(null)
  const [edgeWidthPreview, setEdgeWidthPreview] = useState<{
    edgeId: string
    width: number
  } | null>(null)
  const [edgeOpacityPreview, setEdgeOpacityPreview] = useState<{
    edgeId: string
    opacity: number
  } | null>(null)
  const [edgeColorPreview, setEdgeColorPreview] = useState<{ edgeId: string; color: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const showNotice = useCallback((message: string) => {
    setNotice(message)
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current)
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null)
      noticeTimerRef.current = null
    }, 3200)
  }, [])

  useEffect(() => {
    return () => {
      zoomSeqRef.current += 1
      targetZoomRef.current = null
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current)
      }
    }
  }, [])

  const commitCurrentViewport = useCallback(() => {
    const vp = reactFlow.getViewport()
    setZoom(vp.zoom)
    onViewport({ x: vp.x, y: vp.y, zoom: vp.zoom })
  }, [reactFlow, onViewport])

  const navigateToCanvas = useCallback(
    (targetCanvasId: string, nodeId: string) => {
      if (targetZoomRef.current !== null) {
        const finalZoom = targetZoomRef.current
        zoomSeqRef.current += 1
        targetZoomRef.current = null
        void reactFlow.zoomTo(finalZoom, { duration: 0 })
      }
      commitCurrentViewport()
      onNavigate(targetCanvasId, nodeId)
    },
    [reactFlow, commitCurrentViewport, onNavigate],
  )

  // Sincroniza quando initialSelection muda por criação externa (ex: CanvasDialog)
  useEffect(() => {
    if (initialSelection === lastInitialSelectionRef.current) {
      return
    }
    lastInitialSelectionRef.current = initialSelection
    if (!initialSelection) {
      setSelectedNodeIds([])
      setSelectedEdgeId(null)
      setSelectedEdgeIds([])
      setSelectedGroupId(null)
      return
    }
    const matchingNode = snapshot.nodes.find((n) => n.id === initialSelection)
    if (matchingNode) {
      setSelectedNodeIds([matchingNode.id])
      setSelectedEdgeId(null)
      setSelectedEdgeIds([])
      setSelectedGroupId(null)
      onSelect(matchingNode.id)
      return
    }
    const matchingEdge = snapshot.edges.find((e) => e.id === initialSelection)
    if (matchingEdge) {
      setSelectedNodeIds([])
      setSelectedEdgeId(matchingEdge.id)
      setSelectedEdgeIds([matchingEdge.id])
      setSelectedGroupId(null)
      onSelect(matchingEdge.id)
      return
    }
    const matchingGroup = snapshot.groups.find((g) => g.id === initialSelection)
    if (matchingGroup) {
      setSelectedNodeIds([])
      setSelectedEdgeId(null)
      setSelectedEdgeIds([])
      setSelectedGroupId(matchingGroup.id)
      onSelect(matchingGroup.id)
    }
  }, [initialSelection, snapshot.nodes, snapshot.edges, snapshot.groups, onSelect])

  // Limpa seleções órfãs caso snapshot mude (undo/redo)
  useEffect(() => {
    setSelectedNodeIds((prev) =>
      prev.filter((id) => snapshot.nodes.some((n) => n.id === id) || draftNode?.id === id),
    )
    setSelectedEdgeId((prev) =>
      prev && snapshot.edges.some((e) => e.id === prev) ? prev : null,
    )
    setSelectedEdgeIds((prev) => {
      const next = prev.filter((id) => snapshot.edges.some((e) => e.id === id))
      return next.length === prev.length ? prev : next
    })
    setSelectedGroupId((prev) =>
      prev && snapshot.groups.some((g) => g.id === prev) ? prev : null,
    )
  }, [snapshot.nodes, snapshot.edges, snapshot.groups, draftNode?.id])

  useEffect(() => {
    setEdgeWidthPreview((prev) =>
      prev && prev.edgeId === selectedEdgeId ? prev : null,
    )
    setEdgeOpacityPreview((prev) =>
      prev && prev.edgeId === selectedEdgeId ? prev : null,
    )
    setEdgeColorPreview((prev) =>
      prev && prev.edgeId === selectedEdgeId ? prev : null,
    )
  }, [selectedEdgeId])

  const selectSingleNode = useCallback(
    (nodeId: string | null) => {
      setSelectedNodeIds(nodeId ? [nodeId] : [])
      setSelectedEdgeId(null)
      setSelectedEdgeIds([])
      setSelectedGroupId(null)
      onSelect(nodeId)
    },
    [onSelect],
  )

  const selectSingleEdge = useCallback(
    (edgeId: string | null) => {
      setSelectedNodeIds([])
      setSelectedEdgeId(edgeId)
      setSelectedEdgeIds(edgeId ? [edgeId] : [])
      setSelectedGroupId(null)
      onSelect(edgeId)
    },
    [onSelect],
  )

  const selectGroup = useCallback(
    (groupId: string | null) => {
      setSelectedNodeIds([])
      setSelectedEdgeId(null)
      setSelectedEdgeIds([])
      setPropertiesOpen(false)
      setSelectedGroupId(groupId)
      onSelect(groupId)
    },
    [onSelect],
  )

  const clearSelection = useCallback(() => {
    setSelectedNodeIds([])
    setSelectedEdgeId(null)
    setSelectedEdgeIds([])
    setSelectedGroupId(null)
    setPropertiesOpen(false)
    setRevealedSearchMatch(null)
    onSelect(null)
  }, [onSelect])

  const handleImageInserted = useCallback(
    (nodeId: string, nodeIds: string[]) => {
      if (nodeIds.length > 1) {
        setSelectedNodeIds(nodeIds)
        setSelectedEdgeId(null)
        setSelectedEdgeIds([])
        setSelectedGroupId(null)
      } else {
        selectSingleNode(nodeId)
      }
      boardRef.current?.focus()
    },
    [selectSingleNode],
  )

  const handleImageError = useCallback(
    (message: string) => {
      showNotice(message)
      boardRef.current?.focus()
    },
    [showNotice],
  )

  const {
    inputRef: imageInputRef,
    accept: imageAccept,
    pendingBatch: pendingImageBatch,
    remoteFailure: remoteImageFailure,
    openImagePicker,
    cancelImagePicker,
    handleFileChange: handleImageFileChange,
    importFiles: importImageFiles,
    importWebUrls: importImageWebUrls,
    confirmPendingBatch: confirmPendingImageBatch,
    cancelPendingBatch: cancelPendingImageBatch,
    dismissRemoteFailure: dismissRemoteImageFailure,
    chooseLocalFileAfterRemoteFailure,
  } = useImageInsertion({
    snapshotRef,
    onCommit,
    onInserted: handleImageInserted,
    onError: handleImageError,
    resolveImagePreset: () =>
      resolveScopedDefaultStyle('image', {
        canvasDefaults: snapshotRef.current.canvas.defaultStyles,
        projectDefaults: projectDefaultStyles,
        globalDefaults: getGlobalDefaultStyles(isDemoSnapshot(snapshotRef.current)),
      }).preset,
  })

  const getViewportCenterFlow = useCallback((): Position => {
    const rect = boardRef.current?.getBoundingClientRect()
    if (!rect) {
      return { x: 640, y: 360 }
    }
    return reactFlow.screenToFlowPosition({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    })
  }, [reactFlow])

  const openDraftNoteAt = useCallback(
    (point: Position) => {
      const now = Date.now()
      const id = createId('nota')
      const nextDraft: TextNodeRecord = withTextDescriptionState(
        applyPresetToNewNode(
          {
            id,
            canvasId: snapshot.canvas.id,
            type: 'text',
            position: { x: Math.round(point.x), y: Math.round(point.y) },
            width: DRAFT_NOTE_WIDTH,
            height: TITLE_ONLY_DEFAULT_HEIGHT,
            style: { fillOpacity: 1 },
            zIndex: 0,
            schemaVersion: 1,
            createdAt: now,
            updatedAt: now,
            data: {
              title: '',
              content: richTextDocument(''),
              presentation: 'note',
            },
          },
          resolveScopedDefaultStyle('text', {
            canvasDefaults: snapshotRef.current.canvas.defaultStyles,
            projectDefaults: projectDefaultStyles,
            globalDefaults: getGlobalDefaultStyles(isDemoSnapshot(snapshotRef.current)),
          }).preset,
        ),
        'absent',
      )
      setDraftNode(nextDraft)
      setEditingNodeId(id)
      setEditingInitialFocus('title')
      setEditingDescriptionState('absent')
      setRevealedSearchMatch(null)
      setTool('select')
      setConnectState(null)
      selectSingleNode(id)
    },
    [snapshot.canvas.id, snapshot.canvas.defaultStyles, projectDefaultStyles, selectSingleNode],
  )

  const handleCreateShape = useCallback(
    (kind: ShapeKind, rect: ShapeRect) => {
      const now = Date.now()
      const id = createId('forma')
      const baseShape: ShapeNodeRecord = {
        id,
        canvasId: snapshot.canvas.id,
        type: 'shape',
        position: { x: Math.round(rect.x), y: Math.round(rect.y) },
        width: Math.max(32, Math.round(rect.width)),
        height: Math.max(32, Math.round(rect.height)),
        zIndex: 0,
        schemaVersion: 1,
        createdAt: now,
        updatedAt: now,
        data: {
          kind,
          title: '',
        },
      }
      const nextShape = applyPresetToNewNode(
        baseShape,
        resolveScopedDefaultStyle('shape', {
          canvasDefaults: snapshotRef.current.canvas.defaultStyles,
          projectDefaults: projectDefaultStyles,
          globalDefaults: getGlobalDefaultStyles(isDemoSnapshot(snapshotRef.current)),
        }).preset,
      )
      setTool('select')
      setConnectState(null)
      setInsertMenu(null)
      setShapeAnchor(null)
      onCommit({
        ...snapshot,
        nodes: [...snapshot.nodes, nextShape],
      })
      selectSingleNode(id)
      boardRef.current?.focus()
    },
    [snapshot, projectDefaultStyles, onCommit, selectSingleNode],
  )

  const handleCancelShape = useCallback(() => {
    setShapeAnchor(null)
    setTool('select')
    boardRef.current?.focus()
  }, [])

  useEffect(() => {
    if (tool === 'shape' && !shapeAnchor) {
      const overlay = boardRef.current?.querySelector<HTMLElement>(
        '[data-testid="shape-tool-overlay"]',
      )
      overlay?.focus({ preventScroll: true })
    }
  }, [tool, shapeAnchor])

  const commitConnection = useCallback(
    (rawSourceId: string, rawTargetId: string, sourceHandle?: string, targetHandle?: string) => {
      const sourceId = fromGroupFlowId(rawSourceId) ?? rawSourceId
      const targetId = fromGroupFlowId(rawTargetId) ?? rawTargetId
      if (sourceId === targetId) {
        return
      }
      const resolveEndpointBox = (endpointId: string) => {
        const node = snapshot.nodes.find((n) => n.id === endpointId)
        if (node) {
          return { position: node.position, width: node.width, height: node.height }
        }
        const group = snapshot.groups.find((g) => g.id === endpointId)
        if (group) {
          const bounds = computeGroupBounds(group, snapshot.nodes)
          if (bounds) {
            return { position: { x: bounds.x, y: bounds.y }, width: bounds.width, height: bounds.height }
          }
        }
        return null
      }
      const sourceBox = resolveEndpointBox(sourceId)
      const targetBox = resolveEndpointBox(targetId)
      if (!sourceBox || !targetBox) {
        return
      }

      const existing = snapshot.edges.find(
        (edge) =>
          (edge.source === sourceId && edge.target === targetId) ||
          (edge.source === targetId && edge.target === sourceId),
      )

      setConnectState(null)
      setTool('select')

      if (existing) {
        selectSingleEdge(existing.id)
        return
      }

      const autoHandles = chooseHandlesBetween(
        sourceBox as NodeRecord,
        targetBox as NodeRecord,
      )
      const demo = isDemoSnapshot(snapshot)
      const defaultAnchorMode = getDefaultEdgeAnchorMode(demo)
      const now = Date.now()
      const nextEdge: EdgeRecord = {
        id: createId('rel'),
        canvasId: snapshot.canvas.id,
        source: sourceId,
        target: targetId,
        sourceHandle: sourceHandle ?? autoHandles.sourceHandle,
        targetHandle: targetHandle ?? autoHandles.targetHandle,
        ...(defaultAnchorMode === 'auto'
          ? {
              sourceAnchor: { mode: 'auto' as const },
              targetAnchor: { mode: 'auto' as const },
            }
          : {
              sourceAnchor: { mode: 'fixed' as const },
              targetAnchor: { mode: 'fixed' as const },
            }),
        label: '',
        path: getDefaultEdgePath(demo),
        direction: 'none',
        color: '#878783',
        createdAt: now,
        updatedAt: now,
      }

      onCommit({
        ...snapshot,
        edges: [...snapshot.edges, nextEdge],
      })
      selectSingleEdge(nextEdge.id)
    },
    [snapshot, onCommit, selectSingleEdge],
  )

  const handleToolChange = useCallback(
    (nextTool: Tool) => {
      setInsertMenu(null)
      setConnectState(null)
      setShapeAnchor(null)

      if (nextTool === tool && nextTool !== 'select') {
        setTool('select')
        return
      }

      if (nextTool === 'connect') {
        if (snapshot.nodes.length < 2) {
          setTool('select')
          showNotice('Crie dois elementos para poder conectá-los.')
          return
        }
        setTool('connect')
        boardRef.current?.focus()
        return
      }

      setTool(nextTool)
      if (
        nextTool === 'text' ||
        nextTool === 'image' ||
        nextTool === 'subcanvas' ||
        nextTool === 'reference'
      ) {
        boardRef.current?.focus()
      }
    },
    [tool, snapshot.nodes.length, showNotice],
  )

  const handleStartEdit = useCallback(
    (nodeId: string) => {
      const target = snapshot.nodes.find((n) => n.id === nodeId)
      if (!target || (target.type !== 'text' && target.type !== 'image' && target.type !== 'shape')) {
        return
      }
      const currentState =
        target.type === 'text' && target.data.presentation === 'note' ? getTextDescriptionState(target) : undefined
      setTool('select')
      setConnectState(null)
      setInsertMenu(null)
      setRevealedSearchMatch(null)
      setEditingInitialFocus('title')
      setEditingDescriptionState(currentState === 'collapsed' ? 'open' : currentState)
      setEditingNodeId(nodeId)
      selectSingleNode(nodeId)
    },
    [snapshot.nodes, selectSingleNode],
  )

  const handleAddDescription = useCallback(
    (nodeId: string) => {
      const target = draftNode?.id === nodeId ? draftNode : snapshotRef.current.nodes.find((n) => n.id === nodeId)
      if (!target) {
        return
      }
      if (target.type === 'image') {
        setTool('select')
        setConnectState(null)
        setInsertMenu(null)
        setRevealedSearchMatch(null)
        setEditingDescriptionState(undefined)
        setEditingInitialFocus('body')
        setEditingNodeId(nodeId)
        selectSingleNode(nodeId)
        return
      }
      if (target.type !== 'text' || target.data.presentation !== 'note') {
        return
      }
      setTool('select')
      setConnectState(null)
      setInsertMenu(null)
      setRevealedSearchMatch(null)
      setEditingDescriptionState('open')
      setEditingInitialFocus('body')
      setEditingNodeId(nodeId)
      selectSingleNode(nodeId)
    },
    [draftNode, selectSingleNode],
  )

  const handleToggleDescriptionCollapsed = useCallback(
    (nodeId: string) => {
      const currentSnapshot = snapshotRef.current
      const existing = currentSnapshot.nodes.find((n) => n.id === nodeId)
      if (!existing || existing.type !== 'text' || existing.data.presentation !== 'note') {
        return
      }
      if (isRichTextEmpty(existing.data.content)) {
        return
      }
      const nextState: TextDescriptionState = isTextDescriptionCollapsed(existing)
        ? 'open'
        : 'collapsed'
      if (nextState === 'collapsed') {
        setRevealedSearchMatch((prev) => (prev?.nodeId === nodeId ? null : prev))
      }
      const now = Date.now()
      onCommit({
        ...currentSnapshot,
        nodes: currentSnapshot.nodes.map((node) =>
          node.id === nodeId && node.type === 'text'
            ? withTextDescriptionState({ ...node, updatedAt: now }, nextState)
            : node,
        ),
      })
      window.requestAnimationFrame(() => updateNodeInternals(nodeId))
    },
    [onCommit, updateNodeInternals],
  )

  const handleConfirmEdit = useCallback(
    (nodeId: string, nextTitle: string, nextContent: JSONContent, titleAlignment?: TextAlignment, titleMarks?: TitleMark[], typography?: import('../../core/domain/noteFonts').CardTypography) => {
      const richContent = jsonContentToRichText(nextContent)
      const mentionedTargets = extractMentionTargetsFromRichText(richContent)
      const trimmedTitle = nextTitle.trim()
      const emptyBody = isRichTextEmpty(richContent)

      setEditingDescriptionState(undefined)
      setEditingInitialFocus('title')

      const image = snapshot.nodes.find((node) => node.id === nodeId && node.type === 'image')
      if (image?.type === 'image') {
        if (!trimmedTitle) return
        setEditingNodeId(null)
        const legacyDescription = image.data.description.replace(/\r\n?/g, '\n')
        const plainParagraphs = (richContent.content ?? []).map((paragraph) => {
          if (paragraph.type !== 'paragraph' || Object.values(paragraph.attrs ?? {}).some((value) => value != null)) return null
          const runs = paragraph.content ?? []
          if (runs.some((run) => run.type !== 'text' || run.marks?.length)) return null
          return runs.map((run) => run.text ?? '').join('')
        })
        const preservesLegacyDescription =
          !image.data.caption && !plainParagraphs.includes(null) && plainParagraphs.join('\n') === legacyDescription
        const description = preservesLegacyDescription
          ? image.data.description
          : emptyBody ? '' : extractPlainText(richContent).trim()
        const now = Date.now()
        onCommit({
          ...snapshot,
          nodes: snapshot.nodes.map((node) => {
            if (node.id !== nodeId || node.type !== 'image') return node
            const updated: NodeRecord = {
              ...node,
              updatedAt: now,
              data: {
                ...node.data,
                title: trimmedTitle,
                titleMarks,
                typography,
                description,
                caption: emptyBody || preservesLegacyDescription ? undefined : richContent,
                detailsVisible: true,
              },
            }
            return syncMentionCardLinks(updated, mentionedTargets, now)
          }),
        })
        selectSingleNode(nodeId)
        window.requestAnimationFrame(() => updateNodeInternals(nodeId))
        return
      }

      const shape = snapshot.nodes.find((node) => node.id === nodeId && node.type === 'shape')
      if (shape?.type === 'shape') {
        setEditingNodeId(null)
        const now = Date.now()
        onCommit({
          ...snapshot,
          nodes: snapshot.nodes.map((node) => {
            if (node.id !== nodeId || node.type !== 'shape') return node
            const updated: NodeRecord = {
              ...node,
              updatedAt: now,
              data: {
                ...node.data,
                contentTitle: trimmedTitle,
                content: richContent,
                titleAlignment,
                titleMarks,
                typography,
              },
            }
            return syncMentionCardLinks(updated, mentionedTargets, now)
          }),
        })
        selectSingleNode(nodeId)
        window.requestAnimationFrame(() => updateNodeInternals(nodeId))
        return
      }

      if (draftNode && draftNode.id === nodeId) {
        setDraftNode(null)
        setEditingNodeId(null)
        if (trimmedTitle.length === 0 && emptyBody) {
          selectSingleNode(null)
          return
        }
        const now = Date.now()
        const nextState: TextDescriptionState = emptyBody ? 'absent' : 'open'
        const nextHeight =
          nextState === 'absent'
            ? TITLE_ONLY_DEFAULT_HEIGHT
            : Math.max(draftNode.height, EXPANDED_NOTE_DEFAULT_HEIGHT)
        const committed: NodeRecord = syncMentionCardLinks(
          withTextDescriptionState(
            {
              ...draftNode,
              height: nextHeight,
              updatedAt: now,
              data: {
                ...draftNode.data,
                title: trimmedTitle || 'Nota sem título',
                titleAlignment,
                titleMarks,
                typography,
                content: richContent,
              },
            },
            nextState,
          ),
          mentionedTargets,
          now,
        )
        onCommit({
          ...snapshot,
          nodes: [...snapshot.nodes, committed],
        })
        selectSingleNode(committed.id)
        return
      }

      const existing = snapshot.nodes.find((n) => n.id === nodeId)
      setEditingNodeId(null)
      if (!existing || existing.type !== 'text') {
        return
      }
      const existingState = getTextDescriptionState(existing)
      const now = Date.now()
      const nextNodes = snapshot.nodes.map((node) => {
        if (node.id !== nodeId || node.type !== 'text') {
          return node
        }
        if (existingState === undefined) {
          const updated: NodeRecord = {
            ...node,
            updatedAt: now,
            data: {
              ...node.data,
              title: trimmedTitle || 'Nota sem título',
              titleAlignment,
              titleMarks,
              typography,
              content: richContent,
            },
          }
          return syncMentionCardLinks(updated, mentionedTargets, now)
        }
        const nextState: TextDescriptionState = emptyBody ? 'absent' : 'open'
        const nextHeight =
          nextState === 'open'
            ? Math.max(node.height, EXPANDED_NOTE_DEFAULT_HEIGHT)
            : TITLE_ONLY_DEFAULT_HEIGHT
        return syncMentionCardLinks(
          withTextDescriptionState(
            {
              ...node,
              height: nextHeight,
              updatedAt: now,
              data: {
                ...node.data,
                title: trimmedTitle || 'Nota sem título',
                titleAlignment,
                titleMarks,
                typography,
                content: richContent,
              },
            },
            nextState,
          ),
          mentionedTargets,
          now,
        )
      })
      onCommit({
        ...snapshot,
        nodes: nextNodes,
      })
      selectSingleNode(nodeId)
      window.requestAnimationFrame(() => updateNodeInternals(nodeId))
    },
    [draftNode, snapshot, onCommit, selectSingleNode, updateNodeInternals],
  )

  const handleCancelEdit = useCallback(
    (nodeId: string) => {
      setEditingDescriptionState(undefined)
      setEditingInitialFocus('title')
      if (draftNode && draftNode.id === nodeId) {
        setDraftNode(null)
        setEditingNodeId(null)
        selectSingleNode(null)
        return
      }
      setEditingNodeId(null)
    },
    [draftNode, selectSingleNode],
  )

  const handleTogglePresentation = useCallback(
    (nodeId: string) => {
      const existing = snapshot.nodes.find((n) => n.id === nodeId)
      if (!existing || existing.type !== 'text') {
        return
      }
      const nextPresentation: 'note' | 'free' =
        existing.data.presentation === 'note' ? 'free' : 'note'
      const now = Date.now()
      onCommit({
        ...snapshot,
        nodes: snapshot.nodes.map((node) =>
          node.id === nodeId && node.type === 'text'
            ? {
                ...node,
                updatedAt: now,
                data: {
                  ...node.data,
                  presentation: nextPresentation,
                },
              }
            : node,
        ),
      })
    },
    [snapshot, onCommit],
  )

  const executeDeleteNode = useCallback(
    (nodeId: string) => {
      const result = deleteCardInSnapshot(snapshot, nodeId)
      if (!result) {
        return
      }
      onCommit(result.snapshot)
      selectSingleNode(null)
    },
    [snapshot, onCommit, selectSingleNode],
  )

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (
        editingNodeId !== null ||
        draftNode !== null ||
        resizePreview !== null ||
        resizeSessionRef.current !== null
      ) {
        return
      }
      const target = snapshot.nodes.find((n) => n.id === nodeId)
      if (!target) {
        return
      }
      if (!canDeleteNode(target)) {
        if (target.type === 'subcanvas') setPendingDeleteSubcanvasId(nodeId)
        return
      }
      const demo = isDemoSnapshot(snapshot)
      if (shouldConfirmDeletion(demo)) {
        setPendingDeleteNodeId(nodeId)
        return
      }
      executeDeleteNode(nodeId)
    },
    [editingNodeId, draftNode, resizePreview, snapshot, executeDeleteNode],
  )

  const handleConfirmDeleteNode = useCallback(
    (dontAskAgain: boolean) => {
      if (!pendingDeleteNodeId) {
        return
      }
      const targetId = pendingDeleteNodeId
      setPendingDeleteNodeId(null)
      if (dontAskAgain) {
        setConfirmDeletion(false, isDemoSnapshot(snapshot))
      }
      executeDeleteNode(targetId)
      boardRef.current?.focus()
    },
    [pendingDeleteNodeId, snapshot, executeDeleteNode],
  )

  const handleDuplicateNode = useCallback(
    (nodeId: string) => {
      if (
        editingNodeId !== null ||
        draftNode !== null ||
        resizePreview !== null ||
        resizeSessionRef.current !== null
      ) {
        return
      }
      const target = snapshot.nodes.find((n) => n.id === nodeId)
      if (!target) {
        return
      }
      if (!canDuplicateNode(target)) {
        showNotice(SUBCANVAS_DUPLICATE_NOTICE)
        return
      }
      const result = duplicateCardInSnapshot(snapshot, nodeId)
      if (!result) {
        return
      }
      onCommit(result.snapshot)
      selectSingleNode(result.duplicatedNode.id)
    },
    [editingNodeId, draftNode, resizePreview, snapshot, showNotice, onCommit, selectSingleNode],
  )

  const handleStartConnectFromNode = useCallback(
    (nodeId: string) => {
      if (snapshot.nodes.length + snapshot.groups.length < 2) {
        showNotice('Crie dois elementos para poder conectá-los.')
        return
      }
      setTool('connect')
      setConnectState({ sourceNodeId: nodeId, sourceHandle: 'right' })
      boardRef.current?.focus()
    },
    [snapshot.nodes.length, snapshot.groups.length, showNotice],
  )

  const handleConnectNodeChoice = useCallback(
    (rawNodeId: string, handleId?: string) => {
      if (tool !== 'connect') {
        return
      }
      const nodeId = fromGroupFlowId(rawNodeId) ?? rawNodeId
      if (!connectState) {
        setConnectState({ sourceNodeId: nodeId, sourceHandle: handleId ?? 'right' })
        return
      }
      const sourceId = fromGroupFlowId(connectState.sourceNodeId) ?? connectState.sourceNodeId
      if (sourceId === nodeId) {
        return
      }
      commitConnection(sourceId, nodeId, connectState.sourceHandle, handleId)
    },
    [tool, connectState, commitConnection],
  )

  const measureNodeDomHeight = useCallback((nodeId: string, contentWidth?: number): number | undefined => {
    const boardEl = boardRef.current
    if (!boardEl) {
      return undefined
    }
    const escaped = escapeSelector(nodeId)
    const cardEl = boardEl.querySelector<HTMLElement>(`[data-testid="node-${escaped}"]`)
    if (!cardEl) {
      return undefined
    }
    if (contentWidth === undefined) {
      return cardEl.offsetHeight || undefined
    }

    // A altura da prévia inclui o mínimo do quadro anterior. Meça só o conteúdo
    // na largura pedida para que esse mínimo não impeça o arraste para dentro.
    const { style } = cardEl
    const { width, height, minHeight } = style
    try {
      style.width = `${contentWidth}px`
      style.height = 'auto'
      style.minHeight = '0'
      return cardEl.offsetHeight || undefined
    } finally {
      style.width = width
      style.height = height
      style.minHeight = minHeight
    }
  }, [])

  const cancelActiveGroupDrag = useCallback((): boolean => {
    const session = groupDragSessionRef.current
    if (!session) {
      return false
    }
    groupDragSessionRef.current = null
    session.cleanup()
    if (session.targetElement) {
      try {
        if (session.targetElement.hasPointerCapture(session.pointerId)) {
          session.targetElement.releasePointerCapture(session.pointerId)
        }
      } catch {
        // Ignora caso o ponteiro já tenha sido liberado ou ambiente não suporte pointer capture
      }
    }
    setGroupDragPreview(null)
    setSnapGuides([])
    return true
  }, [])

  useEffect(() => {
    return () => {
      cancelActiveGroupDrag()
    }
  }, [cancelActiveGroupDrag])

  const handleSelectGroup = useCallback(
    (groupId: string) => {
      if (editingNodeId !== null || tool !== 'select' || spacePanning) {
        return
      }
      setInsertMenu(null)
      selectGroup(groupId)
    },
    [editingNodeId, tool, spacePanning, selectGroup],
  )

  const handleStartGroupDrag = useCallback(
    (groupId: string, event: React.PointerEvent<HTMLElement>) => {
      if (
        event.button !== 0 ||
        editingNodeId !== null ||
        tool !== 'select' ||
        spacePanning ||
        resizeSessionRef.current !== null
      ) {
        return
      }
      const targetGroup = snapshotRef.current.groups.find((group) => group.id === groupId)
      if (!targetGroup) {
        return
      }

      event.preventDefault()
      cancelActiveGroupDrag()
      setInsertMenu(null)
      selectGroup(groupId)

      const targetElement = event.currentTarget
      const pointerId = event.pointerId
      try {
        targetElement.setPointerCapture(pointerId)
      } catch {
        // Ignora em ambientes sem suporte a pointer capture
      }

      const startClientX = event.clientX
      const startClientY = event.clientY

      const computeGroupSnapDelta = (rawDx: number, rawDy: number) => {
        if (!snapEnabledRef.current) {
          return { dx: rawDx, dy: rawDy, guides: [] as SnapGuide[] }
        }
        const nodes = snapshotRef.current.nodes
        const currentHeights = heightsRef.current
        const memberRects = []
        const otherRects = []
        for (const node of nodes) {
          const rect = {
            id: node.id,
            x: node.position.x + (node.groupId === groupId ? rawDx : 0),
            y: node.position.y + (node.groupId === groupId ? rawDy : 0),
            width: node.width,
            height: currentHeights[node.id] ?? node.height,
          }
          if (node.groupId === groupId) {
            memberRects.push(rect)
          } else {
            otherRects.push(rect)
          }
        }
        const movingRect = computeBoundingRect(memberRects)
        if (!movingRect) {
          return { dx: rawDx, dy: rawDy, guides: [] as SnapGuide[] }
        }
        const snap = computeSnap({
          movingRect,
          otherRects,
          gridStep: GRID_STEP,
        })
        return {
          dx: rawDx + snap.dx,
          dy: rawDy + snap.dy,
          guides: snap.guides,
        }
      }

      const handlePointerMoveWindow = (moveEvent: PointerEvent) => {
        const session = groupDragSessionRef.current
        if (!session || moveEvent.pointerId !== session.pointerId) {
          return
        }
        const currentZoom = reactFlow.getViewport().zoom || 1
        const rawDx = Math.round((moveEvent.clientX - session.startClientX) / currentZoom)
        const rawDy = Math.round((moveEvent.clientY - session.startClientY) / currentZoom)
        const { dx, dy, guides } = computeGroupSnapDelta(rawDx, rawDy)
        setSnapGuides(guides)
        if (dx === session.delta.x && dy === session.delta.y) {
          return
        }
        session.delta = { x: dx, y: dy }
        setGroupDragPreview({ groupId: session.groupId, delta: { x: dx, y: dy } })
      }

      const handlePointerUpWindow = (upEvent: PointerEvent) => {
        const session = groupDragSessionRef.current
        if (!session || upEvent.pointerId !== session.pointerId) {
          return
        }
        groupDragSessionRef.current = null
        session.cleanup()
        if (session.targetElement) {
          try {
            if (session.targetElement.hasPointerCapture(session.pointerId)) {
              session.targetElement.releasePointerCapture(session.pointerId)
            }
          } catch {
            // Ignora
          }
        }

        const currentZoom = reactFlow.getViewport().zoom || 1
        const rawDx = Math.round((upEvent.clientX - session.startClientX) / currentZoom)
        const rawDy = Math.round((upEvent.clientY - session.startClientY) / currentZoom)
        const { dx, dy } = computeGroupSnapDelta(rawDx, rawDy)
        setGroupDragPreview(null)
        setSnapGuides([])

        if (dx !== 0 || dy !== 0) {
          try {
            const nextSnapshot = moveGroup(snapshotRef.current, session.groupId, { x: dx, y: dy })
            onCommit({
              ...nextSnapshot,
              edges: translateRoutes(nextSnapshot.edges, snapshotRef.current.nodes, nextSnapshot.nodes),
            })
          } catch (error) {
            showNotice(
              error instanceof Error ? error.message : 'Não foi possível mover o grupo.',
            )
          }
        }
      }

      const handlePointerCancelWindow = (cancelEvent: PointerEvent) => {
        const session = groupDragSessionRef.current
        if (!session || cancelEvent.pointerId !== session.pointerId) {
          return
        }
        cancelActiveGroupDrag()
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', handlePointerMoveWindow)
        window.removeEventListener('pointerup', handlePointerUpWindow)
        window.removeEventListener('pointercancel', handlePointerCancelWindow)
      }

      window.addEventListener('pointermove', handlePointerMoveWindow)
      window.addEventListener('pointerup', handlePointerUpWindow)
      window.addEventListener('pointercancel', handlePointerCancelWindow)

      groupDragSessionRef.current = {
        groupId,
        pointerId,
        targetElement,
        startClientX,
        startClientY,
        delta: { x: 0, y: 0 },
        cleanup,
      }
    },
    [
      editingNodeId,
      tool,
      spacePanning,
      cancelActiveGroupDrag,
      selectGroup,
      reactFlow,
      onCommit,
      showNotice,
    ],
  )

  const handlePreviewGroupStyle = useCallback(
    (
      groupId: string | null,
      patch: Partial<Pick<GroupRecord, 'name' | 'color' | 'fillOpacity'>> | null,
    ) => {
      if (!groupId || !patch || Object.keys(patch).length === 0) {
        setGroupStylePreview(null)
        return
      }
      setGroupStylePreview({ groupId, patch })
    },
    [],
  )

  const cancelActiveGroupResize = useCallback((): boolean => {
    const session = groupResizeSessionRef.current
    if (!session) {
      return false
    }
    groupResizeSessionRef.current = null
    session.cleanup()
    if (session.targetElement) {
      try {
        if (session.targetElement.hasPointerCapture(session.pointerId)) {
          session.targetElement.releasePointerCapture(session.pointerId)
        }
      } catch {
        // Ignora caso o ponteiro já tenha sido liberado
      }
    }
    setGroupResizePreview(null)
    return true
  }, [])

  useEffect(() => {
    return () => {
      cancelActiveGroupResize()
    }
  }, [cancelActiveGroupResize])

  const handleStartGroupResize = useCallback(
    (groupId: string, handle: ResizeHandle, event: React.PointerEvent<HTMLElement>) => {
      if (
        event.button !== 0 ||
        editingNodeId !== null ||
        tool !== 'select' ||
        spacePanning ||
        resizeSessionRef.current !== null ||
        groupDragSessionRef.current !== null
      ) {
        return
      }
      const currentSnapshot = snapshotRef.current
      const targetGroup = currentSnapshot.groups.find((group) => group.id === groupId)
      if (!targetGroup) {
        return
      }
      const startMembers = currentSnapshot.nodes.filter((node) => node.groupId === groupId)
      if (startMembers.length === 0) {
        return
      }
      const startBounds = computeGroupBounds(targetGroup, currentSnapshot.nodes, heightsRef.current)
      if (!startBounds) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      cancelActiveGroupResize()
      cancelActiveGroupDrag()
      setInsertMenu(null)
      selectGroup(groupId)

      const targetElement = event.currentTarget
      const pointerId = event.pointerId
      try {
        targetElement.setPointerCapture(pointerId)
      } catch {
        // Ignora em ambientes sem suporte a pointer capture
      }

      const startPadding = resolveGroupPadding(targetGroup)
      const startClientX = event.clientX
      const startClientY = event.clientY

      const computePreview = (moveEvent: PointerEvent) => {
        const currentZoom = reactFlow.getViewport().zoom || 1
        const dx = (moveEvent.clientX - startClientX) / currentZoom
        const dy = (moveEvent.clientY - startClientY) / currentZoom
        if (moveEvent.shiftKey) {
          const scaled = computeProportionalGroupScale({
            group: targetGroup,
            members: startMembers,
            heights: heightsRef.current,
            startBounds,
            handle,
            dx,
            dy,
          })
          return {
            padding: scaled.padding,
            members: scaled.members,
          }
        }
        return {
          padding: computeGroupResizePadding({
            startPadding,
            handle,
            dx,
            dy,
          }),
          members: undefined,
        }
      }

      const handlePointerMoveWindow = (moveEvent: PointerEvent) => {
        const session = groupResizeSessionRef.current
        if (!session || moveEvent.pointerId !== session.pointerId) {
          return
        }
        const preview = computePreview(moveEvent)
        setGroupResizePreview({
          groupId: session.groupId,
          padding: preview.padding,
          ...(preview.members ? { members: preview.members } : {}),
        })
      }

      const handlePointerUpWindow = (upEvent: PointerEvent) => {
        const session = groupResizeSessionRef.current
        if (!session || upEvent.pointerId !== session.pointerId) {
          return
        }
        groupResizeSessionRef.current = null
        session.cleanup()
        if (session.targetElement) {
          try {
            if (session.targetElement.hasPointerCapture(session.pointerId)) {
              session.targetElement.releasePointerCapture(session.pointerId)
            }
          } catch {
            // Ignora
          }
        }

        const result = computePreview(upEvent)
        setGroupResizePreview(null)

        try {
          const prevSnapshot = snapshotRef.current
          if (result.members) {
            const nextSnapshot = scaleGroup(prevSnapshot, session.groupId, result.members, result.padding)
            if (nextSnapshot !== prevSnapshot) {
              onCommit({
                ...nextSnapshot,
                edges: translateRoutes(nextSnapshot.edges, prevSnapshot.nodes, nextSnapshot.nodes),
              })
            }
          } else {
            const nextSnapshot = resizeGroupFrame(prevSnapshot, session.groupId, result.padding)
            if (nextSnapshot !== prevSnapshot) {
              onCommit(nextSnapshot)
            }
          }
        } catch (error) {
          showNotice(
            error instanceof Error ? error.message : 'Não foi possível redimensionar o grupo.',
          )
        }
      }

      const handlePointerCancelWindow = (cancelEvent: PointerEvent) => {
        const session = groupResizeSessionRef.current
        if (!session || cancelEvent.pointerId !== session.pointerId) {
          return
        }
        cancelActiveGroupResize()
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', handlePointerMoveWindow)
        window.removeEventListener('pointerup', handlePointerUpWindow)
        window.removeEventListener('pointercancel', handlePointerCancelWindow)
      }

      window.addEventListener('pointermove', handlePointerMoveWindow)
      window.addEventListener('pointerup', handlePointerUpWindow)
      window.addEventListener('pointercancel', handlePointerCancelWindow)

      groupResizeSessionRef.current = {
        groupId,
        handle,
        pointerId,
        targetElement,
        startClientX,
        startClientY,
        startBounds,
        startPadding,
        startMembers,
        cleanup,
      }
    },
    [
      editingNodeId,
      tool,
      spacePanning,
      cancelActiveGroupResize,
      cancelActiveGroupDrag,
      selectGroup,
      reactFlow,
      onCommit,
      showNotice,
    ],
  )

  const cancelActiveResize = useCallback((): boolean => {
    const session = resizeSessionRef.current
    if (!session) {
      return false
    }
    resizeSessionRef.current = null
    session.cleanup()
    if (session.targetElement) {
      try {
        if (session.targetElement.hasPointerCapture(session.pointerId)) {
          session.targetElement.releasePointerCapture(session.pointerId)
        }
      } catch {
        // Ignora caso o ponteiro já tenha sido liberado ou ambiente não suporte pointer capture
      }
    }
    setResizePreview(null)
    window.requestAnimationFrame(() => updateNodeInternals(session.nodeId))
    return true
  }, [updateNodeInternals])

  useEffect(() => {
    return () => {
      cancelActiveResize()
    }
  }, [cancelActiveResize])

  const handleStartResize = useCallback(
    (nodeId: string, handle: ResizeHandle, event: React.PointerEvent<HTMLElement>) => {
      const target = snapshotRef.current.nodes.find((node) => node.id === nodeId)
      if (!target || editingNodeId !== null || tool === 'connect') {
        return
      }

      cancelActiveResize()

      const limits = getResizeLimits(target)
      const canLockSquare = target.type === 'text' || target.type === 'shape'
      const measuredStartHeight = limits.autoContentHeight
        ? Math.max(target.height, measureNodeDomHeight(nodeId) ?? Math.round(heights[nodeId] ?? 0))
        : target.height
      const startRect: NodeRect = {
        x: target.position.x,
        y: target.position.y,
        width: target.width,
        height: measuredStartHeight,
      }

      const targetElement = event.currentTarget
      const pointerId = event.pointerId
      try {
        targetElement.setPointerCapture(pointerId)
      } catch {
        // Ignora em ambientes sem suporte a pointer capture
      }

      const startClientX = event.clientX
      const startClientY = event.clientY

      const measureResize = (pointerEvent: PointerEvent) => {
        const zoom = reactFlow.getViewport().zoom || 1
        const lockSquare = canLockSquare && pointerEvent.shiftKey
        const params = {
          startRect,
          handle,
          dx: (pointerEvent.clientX - startClientX) / zoom,
          dy: (pointerEvent.clientY - startClientY) / zoom,
          lockSquare,
          limits,
        }
        const rect = computeResizedRect(params)
        if (lockSquare && limits.autoContentHeight) {
          const contentHeight = measureNodeDomHeight(nodeId, rect.width)
          if (contentHeight !== undefined && contentHeight > rect.height) {
            return {
              rect: computeResizedRect({
                ...params,
                limits: { ...limits, minHeight: contentHeight },
              }),
              lockSquare,
            }
          }
        }
        return { rect, lockSquare }
      }

      const handlePointerMoveWindow = (moveEvent: PointerEvent) => {
        const session = resizeSessionRef.current
        if (!session || moveEvent.pointerId !== session.pointerId) {
          return
        }
        setResizePreview({
          nodeId: session.nodeId,
          handle: session.handle,
          startRect: session.startRect,
          ...measureResize(moveEvent),
        })
      }

      const handlePointerUpWindow = (upEvent: PointerEvent) => {
        const session = resizeSessionRef.current
        if (!session || upEvent.pointerId !== session.pointerId) {
          return
        }
        resizeSessionRef.current = null
        session.cleanup()
        if (session.targetElement) {
          try {
            if (session.targetElement.hasPointerCapture(session.pointerId)) {
              session.targetElement.releasePointerCapture(session.pointerId)
            }
          } catch {
            // Ignora
          }
        }

        const { rect, lockSquare } = measureResize(upEvent)
        let finalRect = rect

        if (session.limits.autoContentHeight && !lockSquare) {
          const domHeight = measureNodeDomHeight(session.nodeId, finalRect.width)
          const targetNode = snapshotRef.current.nodes.find((n) => n.id === session.nodeId)
          const isDetailedImage =
            targetNode?.type === 'image' && targetNode.data.detailsVisible !== false
          if (domHeight !== undefined && (isDetailedImage || domHeight > finalRect.height)) {
            finalRect = {
              ...finalRect,
              height: domHeight,
              y: session.handle.includes('n')
                ? Math.round(session.startRect.y + session.startRect.height - domHeight)
                : finalRect.y,
            }
          }
        }

        setResizePreview(null)

        const currentSnapshot = snapshotRef.current
        const original = currentSnapshot.nodes.find((n) => n.id === session.nodeId)
        if (!original) {
          return
        }

        const changed =
          original.position.x !== finalRect.x ||
          original.position.y !== finalRect.y ||
          original.width !== finalRect.width ||
          original.height !== finalRect.height

        if (changed) {
          const now = Date.now()
          const nextNodes = currentSnapshot.nodes.map((node) =>
            node.id === session.nodeId
              ? {
                  ...node,
                  position: { x: finalRect.x, y: finalRect.y },
                  width: finalRect.width,
                  height: finalRect.height,
                  updatedAt: now,
                }
              : node,
          )
          onCommit({
            ...currentSnapshot,
            nodes: nextNodes,
          })
        }

        window.requestAnimationFrame(() => updateNodeInternals(session.nodeId))
      }

      const handlePointerCancelWindow = (cancelEvent: PointerEvent) => {
        const session = resizeSessionRef.current
        if (!session || cancelEvent.pointerId !== session.pointerId) {
          return
        }
        cancelActiveResize()
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', handlePointerMoveWindow)
        window.removeEventListener('pointerup', handlePointerUpWindow)
        window.removeEventListener('pointercancel', handlePointerCancelWindow)
      }

      window.addEventListener('pointermove', handlePointerMoveWindow)
      window.addEventListener('pointerup', handlePointerUpWindow)
      window.addEventListener('pointercancel', handlePointerCancelWindow)

      resizeSessionRef.current = {
        nodeId,
        handle,
        pointerId,
        targetElement,
        startRect,
        limits,
        cleanup,
      }

      setResizePreview({
        nodeId,
        handle,
        startRect,
        rect: startRect,
      })
    },
    [
      editingNodeId,
      tool,
      cancelActiveResize,
      measureNodeDomHeight,
      heights,
      reactFlow,
      onCommit,
      updateNodeInternals,
    ],
  )

  const handleApplyNumericResize = useCallback(
    (
      nodeId: string,
      requestedWidth: number,
      requestedHeight: number,
      changedAxis?: 'width' | 'height',
    ) => {
      const currentSnapshot = snapshotRef.current
      const existing = currentSnapshot.nodes.find((n) => n.id === nodeId)
      if (!existing) {
        return
      }
      const nextSize = computeNumericResize({
        node: existing,
        requestedWidth,
        requestedHeight,
        ...(changedAxis !== undefined ? { changedAxis } : {}),
      })
      const isDetailedImage = existing.type === 'image' && existing.data.detailsVisible !== false
      const measuredHeight = isDetailedImage
        ? measureNodeDomHeight(nodeId, nextSize.width)
        : undefined
      const resolvedHeight = measuredHeight ?? nextSize.height
      if (nextSize.width === existing.width && resolvedHeight === existing.height) {
        return
      }
      const now = Date.now()
      onCommit({
        ...currentSnapshot,
        nodes: currentSnapshot.nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                width: nextSize.width,
                height: resolvedHeight,
                updatedAt: now,
              }
            : node,
        ),
      })
      window.requestAnimationFrame(() => updateNodeInternals(nodeId))
    },
    [onCommit, updateNodeInternals, measureNodeDomHeight],
  )

  useLayoutEffect(() => {
    if (!resizePreview) {
      return
    }
    updateNodeInternals(resizePreview.nodeId)
    const session = resizeSessionRef.current
    if (
      !session ||
      session.nodeId !== resizePreview.nodeId ||
      !session.limits.autoContentHeight ||
      resizePreview.lockSquare
    ) {
      return
    }
    const domHeight = measureNodeDomHeight(resizePreview.nodeId, resizePreview.rect.width)
    const targetNode = snapshotRef.current.nodes.find((n) => n.id === resizePreview.nodeId)
    const isDetailedImage =
      targetNode?.type === 'image' && targetNode.data.detailsVisible !== false
    if (domHeight !== undefined && (isDetailedImage || domHeight > resizePreview.rect.height)) {
      const nextY = resizePreview.handle.includes('n')
        ? Math.round(resizePreview.startRect.y + resizePreview.startRect.height - domHeight)
        : resizePreview.rect.y
      if (nextY !== resizePreview.rect.y || domHeight !== resizePreview.rect.height) {
        const adjustedRect: NodeRect = {
          ...resizePreview.rect,
          y: nextY,
          height: domHeight,
        }
        setResizePreview((prev) =>
          prev && prev.nodeId === resizePreview.nodeId ? { ...prev, rect: adjustedRect } : prev,
        )
      }
    }
  }, [resizePreview, updateNodeInternals, measureNodeDomHeight])

  const prevNodeSizesRef = useRef<Map<string, string>>(new Map())

  useLayoutEffect(() => {
    const prev = prevNodeSizesRef.current
    const next = new Map<string, string>()
    const changedIds: string[] = []

    for (const node of snapshot.nodes) {
      const key = `${node.width}x${node.height}`
      next.set(node.id, key)
      const previousKey = prev.get(node.id)
      if (previousKey !== undefined && previousKey !== key) {
        changedIds.push(node.id)
      }
    }

    prevNodeSizesRef.current = next
    if (changedIds.length > 0) {
      updateNodeInternals(changedIds)
    }
  }, [snapshot.nodes, updateNodeInternals])

  const singleSelectedNodeId =
    selectedNodeIds.length === 1 && !selectedEdgeId && !selectedGroupId
      ? (selectedNodeIds[0] ?? null)
      : null

  const prevSingleSelectedImageRef = useRef<string | null>(null)
  useLayoutEffect(() => {
    const prevId = prevSingleSelectedImageRef.current
    const currentNode = singleSelectedNodeId
      ? snapshot.nodes.find((node) => node.id === singleSelectedNodeId)
      : undefined
    const nextImageId =
      currentNode?.type === 'image' && currentNode.data.detailsVisible !== false
        ? currentNode.id
        : null
    prevSingleSelectedImageRef.current = nextImageId

    const idsToUpdate: string[] = []
    if (prevId && prevId !== nextImageId) {
      idsToUpdate.push(prevId)
    }
    if (nextImageId && nextImageId !== prevId) {
      idsToUpdate.push(nextImageId)
    }
    if (idsToUpdate.length > 0) {
      const frameId = window.requestAnimationFrame(() => updateNodeInternals(idsToUpdate))
      return () => window.cancelAnimationFrame(frameId)
    }
    return undefined
  }, [singleSelectedNodeId, snapshot.nodes, updateNodeInternals])

  const selectedPropertyNode = useMemo(() => {
    if (!propertiesOpen || !singleSelectedNodeId || selectedEdgeId || editingNodeId !== null) {
      return null
    }
    const found = snapshot.nodes.find((n) => n.id === singleSelectedNodeId)
    if (!found || !supportsNodeProperties(found)) {
      return null
    }
    return found
  }, [propertiesOpen, singleSelectedNodeId, selectedEdgeId, editingNodeId, snapshot.nodes])

  const propertyNodeId = selectedPropertyNode?.id
  useLayoutEffect(() => {
    const board = boardRef.current?.getBoundingClientRect()
    if (!propertyNodeId || !board) return

    const bounds = reactFlow.getNodesBounds([propertyNodeId])
    const center = reactFlow.flowToScreenPosition({
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    })
    const right = reactFlow.flowToScreenPosition({ x: bounds.x + bounds.width, y: bounds.y })
    const overlapsRightPanel = right.x > board.right - 324 && center.x > board.left + board.width / 2
    setPropertiesSide(overlapsRightPanel ? 'left' : 'right')
  }, [propertyNodeId, reactFlow])

  useEffect(() => {
    if (propertiesOpen && selectedPropertyNode === null) {
      setPropertiesOpen(false)
    }
  }, [propertiesOpen, selectedPropertyNode])

  useEffect(() => {
    setBorderPreview((prev) =>
      prev && prev.nodeId === selectedPropertyNode?.id ? prev : null,
    )
    setNodeStylePreview((prev) =>
      prev && prev.nodeId === selectedPropertyNode?.id ? prev : null,
    )
  }, [selectedPropertyNode?.id])

  const handleToggleProperties = useCallback((nodeId: string) => {
    const found = snapshotRef.current.nodes.find((n) => n.id === nodeId)
    if (!found || !supportsNodeProperties(found)) {
      setPropertiesOpen(false)
      return
    }
    setPropertiesOpen((prev) => !prev)
  }, [])

  const handleCloseProperties = useCallback(() => {
    setPropertiesOpen(false)
  }, [])

  const handleUpdateNodeTitle = useCallback(
    (nodeId: string, nextTitle: string) => {
      const currentSnapshot = snapshotRef.current
      const existing = currentSnapshot.nodes.find((n) => n.id === nodeId)
      if (!existing || !supportsNodeProperties(existing)) {
        return
      }
      const trimmed = nextTitle.trim()
      if (existing.type !== 'text' && existing.type !== 'shape' && trimmed.length === 0) {
        return
      }
      if (trimmed === existing.data.title) {
        return
      }
      const now = Date.now()
      onCommit({
        ...currentSnapshot,
        nodes: currentSnapshot.nodes.map((node) => {
          if (node.id !== nodeId) {
            return node
          }
          switch (node.type) {
            case 'text':
              return { ...node, updatedAt: now, data: { ...node.data, title: trimmed } }
            case 'image':
              return { ...node, updatedAt: now, data: { ...node.data, title: trimmed } }
            case 'shape':
              return { ...node, updatedAt: now, data: { ...node.data, title: trimmed } }
            case 'subcanvas':
              return { ...node, updatedAt: now, data: { ...node.data, title: trimmed } }
            case 'reference':
              return { ...node, updatedAt: now, data: { ...node.data, title: trimmed } }
          }
        }),
      })
    },
    [onCommit],
  )

  const handleApplyNodeProperties = useCallback(
    (
      nodeId: string,
      payload: {
        title: string
        width: number
        height: number
        changedAxis?: 'width' | 'height'
      },
    ) => {
      const currentSnapshot = snapshotRef.current
      const existing = currentSnapshot.nodes.find((n) => n.id === nodeId)
      if (!existing || !supportsNodeProperties(existing)) {
        return
      }
      const trimmedTitle = payload.title.trim()
      const nextTitle =
        existing.type !== 'text' && existing.type !== 'shape' && trimmedTitle.length === 0
          ? existing.data.title
          : trimmedTitle
      const nextSize = computeNumericResize({
        node: existing,
        requestedWidth: payload.width,
        requestedHeight: payload.height,
        ...(payload.changedAxis !== undefined ? { changedAxis: payload.changedAxis } : {}),
      })
      const isDetailedImage = existing.type === 'image' && existing.data.detailsVisible !== false
      const measuredHeight = isDetailedImage
        ? measureNodeDomHeight(nodeId, nextSize.width)
        : undefined
      const resolvedSize = {
        width: nextSize.width,
        height: measuredHeight ?? nextSize.height,
      }

      const titleChanged = nextTitle !== existing.data.title
      const sizeChanged =
        resolvedSize.width !== existing.width || resolvedSize.height !== existing.height
      if (!titleChanged && !sizeChanged) {
        return
      }

      const now = Date.now()
      onCommit({
        ...currentSnapshot,
        nodes: currentSnapshot.nodes.map((node) => {
          if (node.id !== nodeId) {
            return node
          }
          const updatedGeometry = {
            ...node,
            width: resolvedSize.width,
            height: resolvedSize.height,
            updatedAt: now,
          }
          switch (updatedGeometry.type) {
            case 'text':
              return { ...updatedGeometry, data: { ...updatedGeometry.data, title: nextTitle } }
            case 'image':
              return { ...updatedGeometry, data: { ...updatedGeometry.data, title: nextTitle } }
            case 'shape':
              return { ...updatedGeometry, data: { ...updatedGeometry.data, title: nextTitle } }
            case 'subcanvas':
              return { ...updatedGeometry, data: { ...updatedGeometry.data, title: nextTitle } }
            case 'reference':
              return { ...updatedGeometry, data: { ...updatedGeometry.data, title: nextTitle } }
          }
        }),
      })
      if (sizeChanged) {
        window.requestAnimationFrame(() => updateNodeInternals(nodeId))
      }
    },
    [onCommit, updateNodeInternals, measureNodeDomHeight],
  )

  const handleUpdateLinkTypography = useCallback(
    (nodeId: string, typography: import('../../core/domain/noteFonts').CardTypography) => {
      const current = snapshotRef.current
      const now = Date.now()
      onCommit({
        ...current,
        nodes: current.nodes.map((node) =>
          node.id === nodeId && (node.type === 'reference' || node.type === 'subcanvas')
            ? { ...node, updatedAt: now, data: { ...node.data, typography } }
            : node,
        ),
      })
      window.requestAnimationFrame(() => updateNodeInternals(nodeId))
    },
    [onCommit, updateNodeInternals],
  )

  const handleUpdateNodeStyle = useCallback(
    (nodeId: string, patch: Partial<NodeStyle>) => {
      const currentSnapshot = snapshotRef.current
      const existing = currentSnapshot.nodes.find((n) => n.id === nodeId)
      if (!existing || !supportsNodeProperties(existing)) {
        return
      }
      const nextStyle = normalizeNodeStyle({ ...(existing.style ?? {}), ...patch }, existing)
      if (areNodeStylesEqual(existing.style, nextStyle)) {
        return
      }
      const now = Date.now()
      onCommit({
        ...currentSnapshot,
        nodes: currentSnapshot.nodes.map((node) => {
          if (node.id !== nodeId) {
            return node
          }
          if (nextStyle === undefined) {
            const { style: _removed, ...rest } = node
            return { ...rest, updatedAt: now } as NodeRecord
          }
          return { ...node, style: nextStyle, updatedAt: now }
        }),
      })
    },
    [onCommit],
  )

  const handleResetNodeStyle = useCallback(
    (nodeId: string) => {
      setBorderPreview((prev) => (prev?.nodeId === nodeId ? null : prev))
      setNodeStylePreview((prev) => (prev?.nodeId === nodeId ? null : prev))
      const currentSnapshot = snapshotRef.current
      const existing = currentSnapshot.nodes.find((n) => n.id === nodeId)
      if (!existing || !supportsNodeProperties(existing) || existing.style === undefined) {
        return
      }
      const now = Date.now()
      onCommit({
        ...currentSnapshot,
        nodes: currentSnapshot.nodes.map((node) => {
          if (node.id !== nodeId) {
            return node
          }
          const { style: _removed, ...rest } = node
          return { ...rest, updatedAt: now } as NodeRecord
        }),
      })
    },
    [onCommit],
  )

  const handleCopyNodeStyle = useCallback(
    (nodeId: string) => {
      const target = snapshotRef.current.nodes.find((n) => n.id === nodeId)
      if (!target) return
      const extracted = extractNodeStyle(target)
      setCopiedNodeStyle(extracted)
      showNotice('Estilo copiado. Selecione um cartão do mesmo tipo para colar.')
    },
    [showNotice],
  )

  const handlePasteNodeStyle = useCallback(
    (nodeId: string) => {
      if (!copiedNodeStyle) return
      const currentSnapshot = snapshotRef.current
      const target = currentSnapshot.nodes.find((n) => n.id === nodeId)
      if (!target) return
      const applied = applyExtractedNodeStyle(target, copiedNodeStyle, { now: Date.now() })
      if (applied === null) {
        showNotice('O estilo copiado só pode ser aplicado a cartões do mesmo tipo.')
        return
      }
      if (applied === target) {
        showNotice('O cartão já usa esse estilo.')
        return
      }
      onCommit({
        ...currentSnapshot,
        nodes: currentSnapshot.nodes.map((node) => (node.id === nodeId ? applied : node)),
      })
      showNotice('Estilo aplicado preservando conteúdo e vínculos.')
    },
    [copiedNodeStyle, onCommit, showNotice],
  )

  const handleToggleStyleBrush = useCallback(
    (nodeId: string) => {
      if (styleBrush !== null) {
        setStyleBrush(null)
        showNotice('Pincel de estilo desativado.')
        return
      }
      const target = snapshotRef.current.nodes.find((n) => n.id === nodeId)
      if (!target) return
      const extracted = extractNodeStyle(target)
      setStyleBrush(extracted)
      setCopiedNodeStyle(extracted)
      setPropertiesOpen(false)
      showNotice('Pincel ativo. Clique em outro cartão do mesmo tipo para aplicar.')
    },
    [styleBrush, showNotice],
  )

  const handleBatchNodeStyle = useCallback(
    (patch: NodeStyleBatchPatch) => {
      const currentSnapshot = snapshotRef.current
      const next = applyNodeStyleBatch(currentSnapshot, selectedNodeIdsRef.current, patch)
      if (next !== currentSnapshot) {
        onCommit(next)
      }
    },
    [onCommit],
  )

  const handleBatchEdgeStyle = useCallback(
    (patch: EdgeStyleBatchPatch) => {
      const currentSnapshot = snapshotRef.current
      const next = applyEdgeStyleBatch(currentSnapshot, selectedEdgeIds, patch)
      if (next !== currentSnapshot) {
        onCommit(next)
      }
    },
    [onCommit, selectedEdgeIds],
  )

  const [globalDefaultStylesVersion, setGlobalDefaultStylesVersion] = useState(0)

  const handleSetDefaultStyle = useCallback(
    (nodeId: string, scope: Exclude<StyleDefaultScope, 'system'>) => {
      const currentSnapshot = snapshotRef.current
      const target = currentSnapshot.nodes.find((n) => n.id === nodeId)
      if (!target) return
      const preset = toNodeStylePreset(extractNodeStyle(target))
      const demo = isDemoSnapshot(currentSnapshot)

      if (scope === 'canvas') {
        const nextDefaults = {
          ...(currentSnapshot.canvas.defaultStyles ?? {}),
          [target.type]: preset,
        }
        onCommit({
          ...currentSnapshot,
          canvas: {
            ...currentSnapshot.canvas,
            defaultStyles: nextDefaults,
            updatedAt: Date.now(),
          },
        })
        showNotice('Estilo definido como padrão deste canvas.')
        return
      }
      if (scope === 'project') {
        void onSaveProjectDefaultStyle?.(target.type, preset)
        showNotice('Estilo definido como padrão deste projeto.')
        return
      }
      setGlobalDefaultStyle(target.type, preset, demo)
      setGlobalDefaultStylesVersion((v) => v + 1)
      showNotice('Estilo definido como padrão global.')
    },
    [onCommit, onSaveProjectDefaultStyle, showNotice],
  )

  const handleClearDefaultStyle = useCallback(
    (nodeType: NodeRecord['type'], scope: Exclude<StyleDefaultScope, 'system'>) => {
      const currentSnapshot = snapshotRef.current
      const demo = isDemoSnapshot(currentSnapshot)

      if (scope === 'canvas') {
        const nextDefaults = { ...(currentSnapshot.canvas.defaultStyles ?? {}) }
        delete nextDefaults[nodeType]
        const { defaultStyles: _removed, ...canvasRest } = currentSnapshot.canvas
        onCommit({
          ...currentSnapshot,
          canvas: {
            ...canvasRest,
            ...(Object.keys(nextDefaults).length > 0 ? { defaultStyles: nextDefaults } : {}),
            updatedAt: Date.now(),
          },
        })
        showNotice('Padrão do canvas removido.')
        return
      }
      if (scope === 'project') {
        void onSaveProjectDefaultStyle?.(nodeType, null)
        showNotice('Padrão do projeto removido.')
        return
      }
      setGlobalDefaultStyle(nodeType, null, demo)
      setGlobalDefaultStylesVersion((v) => v + 1)
      showNotice('Padrão global removido.')
    },
    [onCommit, onSaveProjectDefaultStyle, showNotice],
  )

  const handleUpdateImage = useCallback<NodeInteractionCallbacks['onUpdateImage']>(
    (id, changes) => {
      const current = snapshotRef.current
      const image = current.nodes.find((node) => node.id === id)
      if (image?.type !== 'image') return

      const prevData = getImageExtendedData(image)
      const nextData: ImageNodeExtendedData = { ...prevData }

      if (changes.title !== undefined) {
        const trimmedTitle = changes.title.trim()
        if (trimmedTitle.length > 0) {
          nextData.title = trimmedTitle
        }
      }

      if ('caption' in changes) {
        if (changes.caption && !isRichTextEmpty(changes.caption)) {
          nextData.caption = changes.caption
          if (changes.description === undefined) {
            nextData.description = extractPlainText(changes.caption).trim()
          }
        } else {
          delete nextData.caption
        }
      }

      if (changes.description !== undefined) {
        nextData.description = changes.description
      }

      if (changes.detailsVisible !== undefined) {
        nextData.detailsVisible = changes.detailsVisible
      }

      if (changes.textExpanded !== undefined) {
        if (changes.textExpanded) {
          nextData.textExpanded = true
        } else {
          delete nextData.textExpanded
        }
      }

      if ('crop' in changes) {
        const normalizedCrop = normalizeImageCrop(changes.crop)
        if (normalizedCrop) {
          nextData.crop = normalizedCrop
        } else {
          delete nextData.crop
        }
      }

      const prevDetailsVisible = prevData.detailsVisible !== false
      const nextDetailsVisible = nextData.detailsVisible !== false
      const prevTextExpanded = Boolean(prevData.textExpanded)
      const nextTextExpanded = Boolean(nextData.textExpanded)
      const prevEffectiveRatio = getImageEffectiveRatio(image, changes.naturalRatio)
      const nextEffectiveRatio = getImageEffectiveRatio({ ...image, data: nextData }, changes.naturalRatio)
      const prevMediaHeight = computeImageMediaHeight(image.width, prevEffectiveRatio)
      const nextMediaHeight = computeImageMediaHeight(image.width, nextEffectiveRatio)

      let nextHeight = image.height
      const geometryAffected =
        prevDetailsVisible !== nextDetailsVisible ||
        prevTextExpanded !== nextTextExpanded ||
        !areImageCropsEqual(prevData.crop, nextData.crop) ||
        changes.detailsHeight !== undefined

      if (geometryAffected) {
        if (!nextDetailsVisible) {
          nextHeight = nextMediaHeight
        } else {
          const measuredDetails =
            changes.detailsHeight !== undefined && changes.detailsHeight > 0
              ? Math.ceil(changes.detailsHeight)
              : undefined
          let nextDetailSpace: number
          if (measuredDetails !== undefined) {
            nextDetailSpace = nextTextExpanded
              ? measuredDetails
              : Math.min(IMAGE_DETAILS_PREVIEW_MAX_HEIGHT, measuredDetails)
          } else if (prevDetailsVisible) {
            const currentDetailSpace = Math.max(56, Math.round(image.height - prevMediaHeight))
            nextDetailSpace = nextTextExpanded
              ? currentDetailSpace
              : Math.min(IMAGE_DETAILS_PREVIEW_MAX_HEIGHT, currentDetailSpace)
          } else {
            nextDetailSpace = 72
          }
          nextHeight = nextMediaHeight + nextDetailSpace
        }
      }

      const captionChanged =
        JSON.stringify(prevData.caption ?? null) !== JSON.stringify(nextData.caption ?? null)
      const changed =
        nextData.title !== prevData.title ||
        nextData.description !== prevData.description ||
        captionChanged ||
        nextDetailsVisible !== prevDetailsVisible ||
        nextTextExpanded !== prevTextExpanded ||
        !areImageCropsEqual(prevData.crop, nextData.crop) ||
        nextHeight !== image.height

      if (!changed) return

      const updated: NodeRecord = {
        ...image,
        height: nextHeight,
        data: nextData,
        updatedAt: Date.now(),
      }
      onCommit({
        ...current,
        nodes: current.nodes.map((node) => (node.id === id ? updated : node)),
      })
      window.requestAnimationFrame(() => updateNodeInternals(id))
    },
    [onCommit, updateNodeInternals],
  )

  const handleToggleSnap = useCallback(() => {
    setSnapEnabledState((prev) => {
      const next = !prev
      setSnapEnabled(next, isDemoSnapshot(snapshotRef.current))
      if (!next) {
        setSnapGuides([])
      }
      showNotice(
        next ? 'Atração à grade e guias ativadas.' : 'Atração à grade e guias desativadas.',
      )
      return next
    })
  }, [showNotice])

  const handleReorderNodeLayer = useCallback(
    (nodeId: string, action: LayerOrderAction) => {
      const currentSnapshot = snapshotRef.current
      const nextSnapshot = reorderNodeLayerInSnapshot(currentSnapshot, nodeId, action)
      if (!nextSnapshot) {
        return
      }
      onCommit(nextSnapshot)
      const labelByAction: Record<LayerOrderAction, string> = {
        front: 'Cartão enviado para o topo.',
        forward: 'Cartão avançado uma camada.',
        backward: 'Cartão recuado uma camada.',
        back: 'Cartão enviado para o fundo.',
      }
      showNotice(labelByAction[action])
    },
    [onCommit, showNotice],
  )

  const getNodeLayerBoundsCallback = useCallback(
    (nodeId: string) => getNodeLayerBounds(snapshot.nodes, nodeId),
    [snapshot.nodes],
  )

  const callbacks = useMemo<NodeInteractionCallbacks>(
    () => ({
      isConnecting: tool === 'connect',
      connectSourceId: connectState?.sourceNodeId ?? null,
      connectKeyboardTargetId: connectState?.keyboardTargetId ?? null,
      editingNodeId,
      editingInitialFocus,
      editingDescriptionState,
      revealedSearchMatch,
      singleSelectedNodeId,
      resizingNodeId: resizePreview?.nodeId ?? null,
      resizingHandle: resizePreview?.handle ?? null,
      propertiesOpenNodeId: selectedPropertyNode?.id ?? null,
      hasCopiedStyle: copiedNodeStyle !== null,
      copiedStyleType: copiedNodeStyle?.nodeType ?? null,
      styleBrushActive: styleBrush !== null,
      borderPreviewNodeId: borderPreview?.nodeId ?? null,
      borderPreviewColor: borderPreview?.color ?? null,
      onStartEdit: handleStartEdit,
      onCopyNodeStyle: handleCopyNodeStyle,
      onPasteNodeStyle: handlePasteNodeStyle,
      onToggleStyleBrush: handleToggleStyleBrush,
      onReorderNodeLayer: handleReorderNodeLayer,
      getNodeLayerBounds: getNodeLayerBoundsCallback,
      onAddDescription: handleAddDescription,
      onToggleDescriptionCollapsed: handleToggleDescriptionCollapsed,
      onConfirmEdit: handleConfirmEdit,
      onCancelEdit: handleCancelEdit,
      onTogglePresentation: handleTogglePresentation,
      onToggleProperties: handleToggleProperties,
      onCloseProperties: handleCloseProperties,
      onUpdateImage: handleUpdateImage,
      onNavigateTarget: (targetCanvasId, nodeId) => navigateToCanvas(targetCanvasId, nodeId),
      onNavigateCardLink: handleOpenCardLinkNavigation,
      resolveNodeLinks: resolveNodeLinksCallback,
      resolveReferenceTarget: resolveReferenceTargetCallback,
      getMentionTargetOptions: getMentionTargetOptionsCallback,
      resolveMentionTarget: resolveMentionTargetCallback,
      onToggleTaskItem: handleToggleTaskItem,
      onRequestRemoveReference: handleDeleteNode,
      onDuplicateNode: handleDuplicateNode,
      onDeleteNode: handleDeleteNode,
      onStartConnectFromNode: handleStartConnectFromNode,
      onHandleConnectClick: (nodeId, handleId) => handleConnectNodeChoice(nodeId, handleId),
      onStartResize: handleStartResize,
      onApplyNumericResize: handleApplyNumericResize,
      onNotify: showNotice,
    }),
    [
      tool,
      connectState?.sourceNodeId,
      connectState?.keyboardTargetId,
      editingNodeId,
      editingInitialFocus,
      editingDescriptionState,
      revealedSearchMatch,
      singleSelectedNodeId,
      resizePreview?.nodeId,
      resizePreview?.handle,
      selectedPropertyNode?.id,
      copiedNodeStyle,
      styleBrush,
      borderPreview?.nodeId,
      borderPreview?.color,
      handleStartEdit,
      handleCopyNodeStyle,
      handlePasteNodeStyle,
      handleToggleStyleBrush,
      handleReorderNodeLayer,
      getNodeLayerBoundsCallback,
      handleAddDescription,
      handleToggleDescriptionCollapsed,
      handleConfirmEdit,
      handleCancelEdit,
      handleTogglePresentation,
      handleToggleProperties,
      handleCloseProperties,
      handleUpdateImage,
      navigateToCanvas,
      handleOpenCardLinkNavigation,
      resolveNodeLinksCallback,
      resolveReferenceTargetCallback,
      getMentionTargetOptionsCallback,
      resolveMentionTargetCallback,
      handleToggleTaskItem,
      handleDuplicateNode,
      handleDeleteNode,
      handleStartConnectFromNode,
      handleConnectNodeChoice,
      handleStartResize,
      handleApplyNumericResize,
      showNotice,
    ],
  )

  const allNodesWithDraft = useMemo<NodeRecord[]>(() => {
    const base = snapshot.nodes.map((node) => {
      if (resizePreview && resizePreview.nodeId === node.id) {
        return {
          ...node,
          position: { x: resizePreview.rect.x, y: resizePreview.rect.y },
          width: resizePreview.rect.width,
          height: resizePreview.rect.height,
        }
      }
      if (groupResizePreview?.members && groupResizePreview.members[node.id]) {
        const scaled = groupResizePreview.members[node.id]
        return {
          ...node,
          position: { x: scaled.x, y: scaled.y },
          width: scaled.width,
          height: scaled.height,
        }
      }
      if (groupDragPreview && node.groupId === groupDragPreview.groupId) {
        return {
          ...node,
          position: {
            x: node.position.x + groupDragPreview.delta.x,
            y: node.position.y + groupDragPreview.delta.y,
          },
        }
      }
      const override = dragPositions[node.id]
      return override ? { ...node, position: override } : node
    })
    return draftNode ? [...base, draftNode] : base
  }, [snapshot.nodes, dragPositions, draftNode, resizePreview, groupDragPreview, groupResizePreview])

  const effectiveHeights = useMemo<Record<string, number>>(() => {
    const next: Record<string, number> = {}
    for (const node of allNodesWithDraft) {
      if (node.type === 'text') {
        const isEditingThis = editingNodeId === node.id
        const isCollapsed = !isEditingThis && isTextDescriptionCollapsed(node)
        if (resizePreview?.nodeId === node.id) {
          next[node.id] = Math.max(node.height, measureNodeDomHeight(node.id) ?? node.height)
        } else {
          const measured = heights[node.id]
          if (isCollapsed) {
            next[node.id] =
              measured !== undefined ? measured : Math.min(node.height, TITLE_ONLY_DEFAULT_HEIGHT)
          } else {
            next[node.id] = measured !== undefined ? Math.max(node.height, measured) : node.height
          }
        }
      } else if (node.type === 'image' && (node.data.detailsVisible !== false || editingNodeId === node.id)) {
        if (resizePreview?.nodeId === node.id) {
          next[node.id] = measureNodeDomHeight(node.id) ?? node.height
        } else {
          next[node.id] = heights[node.id] ?? node.height
        }
      } else {
        next[node.id] = node.height
      }
    }
    return next
  }, [
    allNodesWithDraft,
    heights,
    resizePreview,
    measureNodeDomHeight,
    editingNodeId,
    editingDescriptionState,
  ])

  const effectiveHeightsRef = useRef<Record<string, number>>(effectiveHeights)
  effectiveHeightsRef.current = effectiveHeights

  useEffect(() => {
    if (!locateRequest || lastLocateSeqRef.current === locateRequest.seq) {
      return
    }
    lastLocateSeqRef.current = locateRequest.seq

    const currentSnapshot = snapshotRef.current
    const currentHeights = effectiveHeightsRef.current
    let centerX: number
    let centerY: number

    if (locateRequest.kind === 'node') {
      const targetNode = currentSnapshot.nodes.find((node) => node.id === locateRequest.id)
      if (!targetNode) {
        return
      }
      if (
        targetNode.type === 'text' &&
        locateRequest.revealDescription &&
        isTextDescriptionCollapsed(targetNode)
      ) {
        const now = Date.now()
        onCommit({
          ...currentSnapshot,
          nodes: currentSnapshot.nodes.map((node) =>
            node.id === targetNode.id && node.type === 'text'
              ? withTextDescriptionState({ ...node, updatedAt: now }, 'open')
              : node,
          ),
        })
        window.requestAnimationFrame(() => updateNodeInternals(targetNode.id))
      }
      const trimmedQuery = locateRequest.query?.trim()
      if (targetNode.type === 'text' && trimmedQuery) {
        setRevealedSearchMatch({ nodeId: targetNode.id, query: trimmedQuery })
      } else {
        setRevealedSearchMatch(null)
      }
      const nodeHeight = currentHeights[targetNode.id] ?? targetNode.height
      centerX = targetNode.position.x + targetNode.width / 2
      centerY = targetNode.position.y + nodeHeight / 2
      selectSingleNode(targetNode.id)
    } else {
      const targetGroup = currentSnapshot.groups.find((group) => group.id === locateRequest.id)
      if (!targetGroup) {
        return
      }
      const bounds = computeGroupBounds(targetGroup, currentSnapshot.nodes, currentHeights)
      if (!bounds) {
        return
      }
      centerX = bounds.x + bounds.width / 2
      centerY = bounds.y + bounds.height / 2
      selectGroup(targetGroup.id)
    }

    zoomSeqRef.current += 1
    targetZoomRef.current = null
    const duration = prefersReducedMotion() ? 0 : 220
    if (locateRequest.viewport) {
      void reactFlow.setViewport(locateRequest.viewport, { duration })
    } else {
      const currentZoom = reactFlow.getViewport().zoom || 1
      void reactFlow.setCenter(centerX, centerY, { zoom: currentZoom, duration })
    }

    const frameId = window.requestAnimationFrame(() => {
      const boardEl = boardRef.current
      if (!boardEl) {
        return
      }
      const escaped = escapeSelector(locateRequest.id)
      if (locateRequest.kind === 'node') {
        const nodeWrapper = boardEl.querySelector<HTMLElement>(
          `.react-flow__node[data-id="${escaped}"]`,
        )
        const cardEl = boardEl.querySelector<HTMLElement>(`[data-testid="node-${escaped}"]`)
        ;(nodeWrapper ?? cardEl ?? boardEl).focus({ preventScroll: true })
      } else {
        const groupTitle = boardEl.querySelector<HTMLElement>(
          `[data-testid="group-${escaped}"] .nexora-group-title`,
        )
        ;(groupTitle ?? boardEl).focus({ preventScroll: true })
      }
    })

    return () => {
      window.cancelAnimationFrame(frameId)
    }
  }, [locateRequest, reactFlow, selectSingleNode, selectGroup, onCommit, updateNodeInternals])

  const isVirtualized = shouldVirtualizeBoard(snapshot.nodes.length, snapshot.edges.length)

  const flowNodes = useMemo<BoardNode[]>(() => {
    const groupNodes: BoardNode[] = []
    const groupIdSet = new Set(snapshot.groups.map((g) => g.id))
    const groupConnectCallbacks: NodeInteractionCallbacks =
      callbacks.connectSourceId && groupIdSet.has(callbacks.connectSourceId)
        ? { ...callbacks, connectSourceId: toGroupFlowId(callbacks.connectSourceId) }
        : callbacks
    for (const baseGroup of snapshot.groups) {
      let group = baseGroup
      if (groupStylePreview && groupStylePreview.groupId === baseGroup.id) {
        group = { ...group, ...groupStylePreview.patch }
      }
      if (groupResizePreview && groupResizePreview.groupId === baseGroup.id) {
        group = { ...group, padding: groupResizePreview.padding }
      }
      const bounds = computeGroupBounds(group, allNodesWithDraft, effectiveHeights)
      if (!bounds) {
        continue
      }
      const isSelected = selectedGroupId === group.id
      const isDragging = groupDragPreview?.groupId === group.id
      const isResizing = groupResizePreview?.groupId === group.id
      let dropPreview: 'enter' | 'exit' | 'dissolve' | null = null
      if (groupDropPreview) {
        if (groupDropPreview.action === 'enter' && groupDropPreview.targetGroupId === group.id) {
          dropPreview = 'enter'
        } else if (groupDropPreview.action === 'exit' && groupDropPreview.sourceGroupId === group.id) {
          dropPreview = groupDropPreview.willDissolve ? 'dissolve' : 'exit'
        } else if (groupDropPreview.action === 'transfer') {
          if (groupDropPreview.targetGroupId === group.id) {
            dropPreview = 'enter'
          } else if (groupDropPreview.sourceGroupId === group.id) {
            dropPreview = groupDropPreview.sourceWillDissolve ? 'dissolve' : 'exit'
          }
        }
      }
      groupNodes.push({
        id: toGroupFlowId(group.id),
        type: 'group',
        position: { x: bounds.x, y: bounds.y },
        measured: { width: bounds.width, height: bounds.height },
        width: bounds.width,
        height: bounds.height,
        style: { width: bounds.width, height: bounds.height },
        selected: isSelected,
        draggable: false,
        selectable: false,
        focusable: false,
        zIndex: -10,
        data: {
          record: group,
          width: bounds.width,
          height: bounds.height,
          isSelected,
          isDragging,
          isResizing,
          dropPreview,
          callbacks: groupConnectCallbacks,
          onSelectGroup: handleSelectGroup,
          onStartGroupDrag: handleStartGroupDrag,
          onStartGroupResize: handleStartGroupResize,
        },
      })
    }

    const selectedNodeIdSet = new Set(selectedNodeIds)
    const prevCache = contentNodeCacheRef.current
    const nextCache = new Map<string, CachedContentNode>()

    const orderedLayerNodes = sortNodesByLayer(allNodesWithDraft)
    const layerOrderById = new Map<string, number>()
    orderedLayerNodes.forEach((node, idx) => {
      layerOrderById.set(node.id, idx)
    })
    const topLayerZ = orderedLayerNodes.length + 10

    const contentNodes: BoardNode[] = allNodesWithDraft.map((baseRecord) => {
      let record = baseRecord
      if (nodeStylePreview && nodeStylePreview.nodeId === baseRecord.id) {
        const previewStyle = normalizeNodeStyle(
          { ...(baseRecord.style ?? {}), ...nodeStylePreview.patch },
          baseRecord,
        )
        if (!areNodeStylesEqual(baseRecord.style, previewStyle)) {
          if (previewStyle === undefined) {
            const { style: _removed, ...rest } = baseRecord
            record = rest as NodeRecord
          } else {
            record = { ...baseRecord, style: previewStyle } as NodeRecord
          }
        }
      }
      const selected = selectedNodeIdSet.has(record.id)
      const isEditing = editingNodeId === record.id
      const isResizing = resizePreview?.nodeId === record.id
      const isCompactText =
        record.type === 'text' && !isEditing && isTextDescriptionCollapsed(record)
      const isDetailedImage = record.type === 'image' && (record.data.detailsVisible !== false || isEditing)
      const nodeHeight =
        record.type === 'text' || isDetailedImage
          ? (effectiveHeights[record.id] ?? record.height)
          : record.height
      const draggable = !isEditing && !isResizing && tool === 'select' && !spacePanning
      const layerOrder = layerOrderById.get(record.id) ?? 0
      const zIndex = isEditing
        ? topLayerZ + 30
        : isResizing
          ? topLayerZ + 20
          : selected
            ? topLayerZ + 10
            : layerOrder + 5
      const isDraft = draftNode?.id === record.id

      const cached = prevCache.get(record.id)
      if (
        cached &&
        cached.record === record &&
        cached.height === nodeHeight &&
        cached.selected === selected &&
        cached.draggable === draggable &&
        cached.zIndex === zIndex &&
        cached.isDraft === isDraft &&
        cached.isCompactText === isCompactText &&
        cached.virtualized === isVirtualized &&
        cached.callbacks === callbacks
      ) {
        nextCache.set(record.id, cached)
        return cached.node
      }

      const reusableHandles =
        isVirtualized &&
        cached !== undefined &&
        cached.virtualized &&
        cached.node.handles !== undefined &&
        cached.record.width === record.width &&
        cached.height === nodeHeight &&
        cached.record.type === record.type &&
        (record.type !== 'shape' ||
          (cached.record.type === 'shape' && cached.record.data.kind === record.data.kind))
          ? cached.node.handles
          : undefined

      const handles = isVirtualized
        ? (reusableHandles ?? computeNodeHandles(record, nodeHeight))
        : undefined

      const common = {
        id: record.id,
        position: record.position,
        width: record.width,
        ...(handles ? { handles } : {}),
        ...(record.type === 'text'
          ? {
              measured: { width: record.width, height: nodeHeight },
              style: isCompactText
                ? { width: record.width }
                : { width: record.width, minHeight: record.height },
            }
          : isDetailedImage
            ? {
                measured: { width: record.width, height: nodeHeight },
                style: { width: record.width },
              }
            : {
                height: record.height,
                measured: { width: record.width, height: record.height },
                style: { width: record.width, height: record.height },
              }),
        selected,
        draggable,
        zIndex,
      }

      let nextNode: BoardNode
      switch (record.type) {
        case 'text':
          nextNode = {
            ...common,
            type: 'text',
            data: {
              record,
              callbacks,
              ...(isDraft ? { isDraft: true } : {}),
            },
          }
          break
        case 'image':
          nextNode = {
            ...common,
            type: 'image',
            data: { record, callbacks },
          }
          break
        case 'shape':
          nextNode = {
            ...common,
            type: 'shape',
            data: { record, callbacks },
          }
          break
        case 'subcanvas':
          nextNode = {
            ...common,
            type: 'subcanvas',
            data: { record, callbacks },
          }
          break
        case 'reference':
          nextNode = {
            ...common,
            type: 'reference',
            data: { record, callbacks },
          }
          break
      }

      nextCache.set(record.id, {
        node: nextNode,
        record,
        height: nodeHeight,
        selected,
        draggable,
        zIndex,
        isDraft,
        isCompactText,
        virtualized: isVirtualized,
        callbacks,
      })
      return nextNode
    })

    contentNodeCacheRef.current = nextCache
    return [...groupNodes, ...contentNodes]
  }, [
    snapshot.groups,
    effectiveHeights,
    allNodesWithDraft,
    selectedNodeIds,
    selectedGroupId,
    groupDragPreview?.groupId,
    handleSelectGroup,
    handleStartGroupDrag,
    handleStartGroupResize,
    groupStylePreview,
    groupResizePreview,
    groupDropPreview,
    editingNodeId,
    editingDescriptionState,
    resizePreview?.nodeId,
    tool,
    spacePanning,
    callbacks,
    draftNode?.id,
    isVirtualized,
    nodeStylePreview,
  ])

  const handleReconnect = useCallback(
    (id: string, end: 'source' | 'target', rawNodeId: string, handle: string, anchor?: EdgeAnchor) => {
      const current = snapshotRef.current
      const nodeId = fromGroupFlowId(rawNodeId) ?? rawNodeId
      try {
        const next = reconnectEndpoint(current, id, end, nodeId, handle, anchor)
        if (next !== current) onCommit(next)
      } catch (error) {
        showNotice(error instanceof Error ? error.message : 'Não foi possível mover a ponta.')
      }
    },
    [onCommit, showNotice],
  )

  const handleRoute = useCallback((id: string, route: EdgeRecord['manualRoute']) => {
    const current = snapshotRef.current
    const edge = current.edges.find(item => item.id === id)
    if (!edge || (edge.path !== 'orthogonal' && edge.path !== 'rounded')) return
    if (JSON.stringify(edge.manualRoute) === JSON.stringify(route)) return
    const updated = { ...edge, updatedAt: Date.now() }
    if (route) updated.manualRoute = route
    else delete updated.manualRoute
    onCommit({ ...current, edges: current.edges.map(item => item.id === id ? updated : item) })
  }, [onCommit])

  const handleBezierChange = useCallback((id: string, controls: EdgeRecord['bezierControls']) => {
    const current = snapshotRef.current
    const edge = current.edges.find(item => item.id === id)
    if (!edge || edge.path !== 'bezier') return
    if (JSON.stringify(controls) === JSON.stringify(edge.bezierControls)) return
    const updated = { ...edge, updatedAt: Date.now() }
    if (controls?.source || controls?.target) updated.bezierControls = controls
    else delete updated.bezierControls
    onCommit({ ...current, edges: current.edges.map(item => item.id === id ? updated : item) })
  }, [onCommit])

  const handleLabelPositionChange = useCallback(
    (id: string, position: { t: number; offset: number } | undefined) => {
      const current = snapshotRef.current
      const edge = current.edges.find((item) => item.id === id)
      if (!edge) return
      const normalized =
        position && Number.isFinite(position.t) && Number.isFinite(position.offset)
          ? {
              t: Math.min(1, Math.max(0, position.t)),
              offset: position.offset,
            }
          : undefined
      const edgeWithLabelPos = edge as EdgeRecord & {
        labelPosition?: { t: number; offset: number }
      }
      if (
        edgeWithLabelPos.labelPosition?.t === normalized?.t &&
        edgeWithLabelPos.labelPosition?.offset === normalized?.offset
      ) {
        return
      }
      const updated = { ...edge, updatedAt: Date.now() } as EdgeRecord & {
        labelPosition?: { t: number; offset: number }
      }
      if (normalized) {
        updated.labelPosition = normalized
      } else {
        delete updated.labelPosition
      }
      onCommit({
        ...current,
        edges: current.edges.map((item) => (item.id === id ? updated : item)),
      })
    },
    [onCommit],
  )

  const routeObstacles = useMemo(() => allNodesWithDraft.map(node => ({
    id: node.id,
    x: node.position.x,
    y: node.position.y,
    width: node.width,
    height: effectiveHeights[node.id] ?? node.height,
  })), [allNodesWithDraft, effectiveHeights])

  const flowEdges = useMemo<BoardEdgeType[]>(() => {
    const groupIdSet = new Set(snapshot.groups.map((group) => group.id))
    const toFlowEndpoint = (id: string) =>
      groupIdSet.has(id) ? toGroupFlowId(id) : id
    const edges = groupDragPreview || Object.keys(dragPositions).length
      ? translateRoutes(snapshot.edges, snapshot.nodes, allNodesWithDraft)
      : snapshot.edges
    return edges.map((edgeRecord) => {
      const width = edgeWidthPreview?.edgeId === edgeRecord.id ? edgeWidthPreview.width : undefined
      const opacity = edgeOpacityPreview?.edgeId === edgeRecord.id ? edgeOpacityPreview.opacity : undefined
      const color = edgeColorPreview?.edgeId === edgeRecord.id ? edgeColorPreview.color : undefined
      const record = width !== undefined || opacity !== undefined || color !== undefined
        ? {
            ...edgeRecord,
            ...(width !== undefined ? { strokeWidth: width } : {}),
            ...(opacity !== undefined ? { strokeOpacity: opacity } : {}),
            ...(color !== undefined ? { color } : {}),
          }
        : edgeRecord
      return {
        id: record.id,
        type: 'nexora',
        source: toFlowEndpoint(record.source),
        target: toFlowEndpoint(record.target),
        ...(record.sourceHandle !== undefined ? { sourceHandle: record.sourceHandle } : {}),
        ...(record.targetHandle !== undefined ? { targetHandle: record.targetHandle } : {}),
        selected: (selectedEdgeId === record.id || selectedEdgeIds.includes(record.id)) && color === undefined,
        data: {
          record,
          onReconnect: handleReconnect,
          obstacles: routeObstacles,
          onRoute: handleRoute,
          onBezierChange: handleBezierChange,
          onLabelPositionChange: handleLabelPositionChange,
        },
      }
    })
  }, [
    snapshot.edges,
    snapshot.nodes,
    selectedEdgeId,
    selectedEdgeIds,
    edgeWidthPreview,
    edgeOpacityPreview,
    edgeColorPreview,
    handleReconnect,
    handleRoute,
    handleBezierChange,
    routeObstacles,
    handleLabelPositionChange,
    allNodesWithDraft,
    groupDragPreview,
    dragPositions,
  ])

  const handleNodesChange = useCallback((changes: NodeChange<BoardNode>[]) => {
    let dimensionUpdates: Array<[string, number]> | null = null
    for (const change of changes) {
      if (change.type !== 'dimensions' || !change.dimensions || isGroupNodeId(change.id)) continue
      if (!dimensionUpdates) {
        dimensionUpdates = []
      }
      dimensionUpdates.push([change.id, change.dimensions.height])
    }
    if (dimensionUpdates) {
      const updates = dimensionUpdates
      setHeights((prev) => {
        let next: Record<string, number> | null = null
        const nodesById = snapshotNodesByIdRef.current
        for (const [id, height] of updates) {
          const existingHeight = prev[id]
          if (existingHeight === height) {
            continue
          }
          if (existingHeight === undefined) {
            const record = nodesById.get(id)
            if (record) {
              if (record.type === 'text') {
                const isCollapsed = isTextDescriptionCollapsed(record)
                const fallbackHeight = isCollapsed
                  ? Math.min(record.height, TITLE_ONLY_DEFAULT_HEIGHT)
                  : record.height
                if (isCollapsed ? height === fallbackHeight : height <= fallbackHeight) {
                  continue
                }
              } else if (record.type === 'image' && record.data.detailsVisible !== false) {
                if (height === record.height) {
                  continue
                }
              } else {
                continue
              }
            }
          }
          if (!next) {
            next = { ...prev }
          }
          next[id] = height
        }
        return next ?? prev
      })
    }
    const selection = changes
      .filter(change => change.type === 'select')
      .filter(change => !isGroupNodeId(change.id))
    if (selection.length && tool === 'select') {
      if (selection.some((change) => change.selected)) {
        setSelectedGroupId(null)
        setSelectedEdgeId(null)
        setSelectedEdgeIds([])
      }
      setSelectedNodeIds((previous) => {
        const ids = new Set(previous)
        for (const change of selection) {
          if (change.selected) ids.add(change.id)
          else ids.delete(change.id)
        }
        return [...ids]
      })
    }
    const positionUpdates: Record<string, Position> = {}
    let hasPositionUpdate = false

    for (const change of changes) {
      if (change.type === 'position' && change.dragging && change.position && !isGroupNodeId(change.id)) {
        positionUpdates[change.id] = change.position
        hasPositionUpdate = true
      }
    }

    if (hasPositionUpdate) {
      if (snapEnabledRef.current) {
        const nodes = snapshotRef.current.nodes
        const currentHeights = heightsRef.current
        const draggingIds = Object.keys(positionUpdates)
        const movingRects = []
        const draggingIdSet = new Set(draggingIds)
        const otherRects = []

        for (const node of nodes) {
          const override = positionUpdates[node.id]
          if (override) {
            draggingIdSet.add(node.id)
            movingRects.push({
              id: node.id,
              x: override.x,
              y: override.y,
              width: node.width,
              height: currentHeights[node.id] ?? node.height,
            })
          } else {
            otherRects.push({
              id: node.id,
              x: node.position.x,
              y: node.position.y,
              width: node.width,
              height: currentHeights[node.id] ?? node.height,
            })
          }
        }

        const movingRect = computeBoundingRect(movingRects)
        if (movingRect) {
          const snap = computeSnap({
            movingRect,
            otherRects,
            gridStep: GRID_STEP,
          })
          const snappedMap = new Map<string, Position>()
          const snappedRecord: Record<string, Position> = {}
          for (const [id, pos] of Object.entries(positionUpdates)) {
            const nextPos = {
              x: Math.round(pos.x + snap.dx),
              y: Math.round(pos.y + snap.dy),
            }
            snappedRecord[id] = nextPos
            snappedMap.set(id, nextPos)
          }
          snappedDragPositionsRef.current = snappedMap
          setSnapGuides(snap.guides)
          setDragPositions((prev) => ({ ...prev, ...snappedRecord }))

          if (draggingIds.length === 1) {
            const singleId = draggingIds[0]
            const singlePos = snappedRecord[singleId]
            const mode = getGroupDragMembership(isDemoSnapshot(snapshotRef.current))
            const resolution = resolveGroupDragMembership({
              snapshot: snapshotRef.current,
              nodeId: singleId,
              position: singlePos,
              mode,
              heights: currentHeights,
            })
            groupDropPreviewRef.current = resolution
            setGroupDropPreview(resolution)
          } else if (groupDropPreviewRef.current !== null) {
            groupDropPreviewRef.current = null
            setGroupDropPreview(null)
          }
          return
        }
      }
      snappedDragPositionsRef.current = null
      setSnapGuides([])
      setDragPositions((prev) => ({ ...prev, ...positionUpdates }))

      const draggingIds = Object.keys(positionUpdates)
      if (draggingIds.length === 1) {
        const singleId = draggingIds[0]
        const singlePos = positionUpdates[singleId]
        const mode = getGroupDragMembership(isDemoSnapshot(snapshotRef.current))
        const resolution = resolveGroupDragMembership({
          snapshot: snapshotRef.current,
          nodeId: singleId,
          position: singlePos,
          mode,
          heights: heightsRef.current,
        })
        groupDropPreviewRef.current = resolution
        setGroupDropPreview(resolution)
      } else if (groupDropPreviewRef.current !== null) {
        groupDropPreviewRef.current = null
        setGroupDropPreview(null)
      }
    } else if (changes.some((c) => c.type === 'position' && !c.dragging && !isGroupNodeId(c.id))) {
      setSnapGuides([])
      if (groupDropPreviewRef.current !== null) {
        groupDropPreviewRef.current = null
        setGroupDropPreview(null)
      }
    }
  }, [tool])

  const commitPositions = useCallback(
    (movedMap: Map<string, Position>) => {
      if (movedMap.size === 0) {
        return
      }

      let changed = false
      const now = Date.now()
      const nextNodes = snapshot.nodes.map((node) => {
        const nextPos = movedMap.get(node.id)
        if (!nextPos) {
          return node
        }
        if (nextPos.x !== node.position.x || nextPos.y !== node.position.y) {
          changed = true
          return { ...node, position: nextPos, updatedAt: now }
        }
        return node
      })

      let nextSnapshot: CanvasSnapshot | null = changed
        ? { ...snapshot, nodes: nextNodes, edges: translateRoutes(snapshot.edges, snapshot.nodes, nextNodes) }
        : null

      if (movedMap.size === 1) {
        const [[singleId, singlePos]] = Array.from(movedMap.entries())
        const mode = getGroupDragMembership(isDemoSnapshot(snapshot))
        const resolution = resolveGroupDragMembership({
          snapshot: nextSnapshot ?? snapshot,
          nodeId: singleId,
          position: singlePos,
          mode,
          heights: heightsRef.current,
        })
        if (resolution) {
          nextSnapshot = applyGroupDragMembership(nextSnapshot ?? snapshot, resolution)
        }
      }

      if (nextSnapshot) {
        onCommit(nextSnapshot)
      }
    },
    [snapshot, onCommit],
  )

  const handleNodeDragStop = useCallback<OnNodeDrag<BoardNode>>(
    (_event, _node, draggedNodes) => {
      const snappedMap = snappedDragPositionsRef.current
      snappedDragPositionsRef.current = null
      groupDropPreviewRef.current = null
      setGroupDropPreview(null)
      setSnapGuides([])
      const movedMap = new Map<string, Position>()
      for (const dragged of draggedNodes) {
        if (!isGroupNodeId(dragged.id)) {
          const snappedPos = snappedMap?.get(dragged.id)
          movedMap.set(
            dragged.id,
            snappedPos ?? {
              x: Math.round(dragged.position.x),
              y: Math.round(dragged.position.y),
            },
          )
        }
      }
      setDragPositions({})
      commitPositions(movedMap)
    },
    [commitPositions],
  )

  const handleEdgesChange = useCallback((_changes: EdgeChange<BoardEdgeType>[]) => {
    // Mudanças de arestas são gerenciadas explicitamente via seleção e onCommit
  }, [])

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) {
        return
      }
      commitConnection(
        connection.source,
        connection.target,
        connection.sourceHandle ?? undefined,
        connection.targetHandle ?? undefined,
      )
    },
    [commitConnection],
  )

  const handlePaneClick = useCallback(
    (event: React.MouseEvent) => {
      setInsertMenu(null)

      if (editingNodeId !== null) {
        return
      }

      if (tool === 'text') {
        const point = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        openDraftNoteAt(point)
        return
      }

      if (tool === 'image') {
        const point = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        setTool('select')
        openImagePicker({ x: Math.round(point.x), y: Math.round(point.y) })
        return
      }

      if (tool === 'subcanvas' || tool === 'reference') {
        const point = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        setTool('select')
        onInsert(tool, { x: Math.round(point.x), y: Math.round(point.y) })
        return
      }

      if (tool === 'connect') {
        setConnectState(null)
        return
      }

      selectSingleNode(null)
    },
    [editingNodeId, tool, reactFlow, openDraftNoteAt, openImagePicker, onInsert, selectSingleNode],
  )

  const handleNodeClick = useCallback(
    (event: React.MouseEvent, node: BoardNode) => {
      if (isGroupNodeId(node.id)) {
        return
      }
      setInsertMenu(null)

      if (tool === 'connect') {
        event.stopPropagation()
        handleConnectNodeChoice(node.id)
        return
      }

      if (styleBrush !== null) {
        event.stopPropagation()
        const currentSnapshot = snapshotRef.current
        const target = currentSnapshot.nodes.find((candidate) => candidate.id === node.id)
        if (!target) return
        const applied = applyExtractedNodeStyle(target, styleBrush, { now: Date.now() })
        if (applied === null) {
          showNotice('O pincel só pode ser aplicado a cartões do mesmo tipo.')
          return
        }
        if (applied !== target) {
          onCommit({
            ...currentSnapshot,
            nodes: currentSnapshot.nodes.map((candidate) =>
              candidate.id === node.id ? applied : candidate,
            ),
          })
          showNotice('Estilo aplicado com o pincel.')
        }
        return
      }

      if (event.shiftKey) {
        const base = preClickSelectionRef.current ?? selectedNodeIdsRef.current
        preClickSelectionRef.current = null
        const exists = base.includes(node.id)
        const next = exists ? base.filter((id) => id !== node.id) : [...base, node.id]
        setSelectedEdgeId(null)
        setSelectedEdgeIds([])
        setSelectedGroupId(null)
        setPropertiesOpen(false)
        setSelectedNodeIds(next)
        onSelect(next[0] ?? null)
        return
      }

      preClickSelectionRef.current = null
      selectSingleNode(node.id)
      if (tool === 'select' && !spacePanning && editingNodeId === null) {
        const currentSnapshot = snapshotRef.current
        const record = currentSnapshot.nodes.find((candidate) => candidate.id === node.id)
        const opensAutomatically = record && supportsNodeProperties(record) &&
          shouldOpenPropertiesOnSelection(isDemoSnapshot(currentSnapshot))
        setPropertiesOpen((wasOpen) => Boolean(opensAutomatically) ||
          (wasOpen && singleSelectedNodeId === node.id))
      }
    },
    [tool, styleBrush, handleConnectNodeChoice, onCommit, onSelect, selectSingleNode, showNotice, spacePanning, editingNodeId, singleSelectedNodeId],
  )

  const handleEdgeClick = useCallback(
    (event: React.MouseEvent, edge: BoardEdgeType) => {
      event.stopPropagation()
      setInsertMenu(null)
      if (tool === 'connect') {
        return
      }
      if (event.shiftKey) {
        setSelectedNodeIds([])
        setSelectedGroupId(null)
        setPropertiesOpen(false)
        setSelectedEdgeIds((prev) => {
          const exists = prev.includes(edge.id)
          const next = exists ? prev.filter((id) => id !== edge.id) : [...prev, edge.id]
          setSelectedEdgeId(next.length === 1 ? (next[0] ?? null) : null)
          return next
        })
        return
      }
      setSelectedEdgeIds([edge.id])
      selectSingleEdge(edge.id)
    },
    [tool, selectSingleEdge],
  )

  const handleEdgeUpdate = useCallback(
    (edgeId: string, style: EdgeStyle) => {
      const current = snapshotRef.current
      const existing = current.edges.find((edge) => edge.id === edgeId)
      if (!existing) {
        return
      }
      const nextDescription = style.description ?? existing.description ?? ''
      const nextStrokeWidth =
        'strokeWidth' in style
          ? style.strokeWidth !== undefined && Number.isFinite(style.strokeWidth)
            ? Math.round(Math.min(8, Math.max(0.5, style.strokeWidth)) * 10) / 10
            : undefined
          : existing.strokeWidth
      const nextStrokePattern =
        'strokePattern' in style ? style.strokePattern : existing.strokePattern
      const nextStrokeOpacity =
        'strokeOpacity' in style
          ? style.strokeOpacity !== undefined && Number.isFinite(style.strokeOpacity)
            ? normalizeEdgeStrokeOpacity(style.strokeOpacity)
            : undefined
          : existing.strokeOpacity
      const nextStrokeFinish =
        'strokeFinish' in style
          ? style.strokeFinish !== undefined
            ? normalizeEdgeStrokeFinish(style.strokeFinish)
            : undefined
          : existing.strokeFinish
      const nextLabelTypography =
        'labelTypography' in style
          ? cleanEdgeLabelTypography(style.labelTypography)
          : existing.labelTypography
      const nextSourceAnchor =
        'sourceAnchor' in style ? style.sourceAnchor : existing.sourceAnchor
      const nextTargetAnchor =
        'targetAnchor' in style ? style.targetAnchor : existing.targetAnchor
      const nextAvoidObstacles =
        'avoidObstacles' in style ? style.avoidObstacles : existing.avoidObstacles
      const nextLayer = 'layer' in style ? style.layer : existing.layer

      const hasChange =
        existing.label !== style.label ||
        (existing.description ?? '') !== nextDescription ||
        existing.path !== style.path ||
        existing.color !== style.color ||
        existing.direction !== style.direction ||
        existing.strokeWidth !== nextStrokeWidth ||
        existing.strokePattern !== nextStrokePattern ||
        existing.strokeOpacity !== nextStrokeOpacity ||
        existing.strokeFinish !== nextStrokeFinish ||
        existing.avoidObstacles !== nextAvoidObstacles ||
        existing.layer !== nextLayer ||
        JSON.stringify(existing.sourceAnchor ?? null) !== JSON.stringify(nextSourceAnchor ?? null) ||
        JSON.stringify(existing.targetAnchor ?? null) !== JSON.stringify(nextTargetAnchor ?? null) ||
        !areEdgeLabelTypographiesEqual(existing.labelTypography, nextLabelTypography)

      if (!hasChange) {
        return
      }

      const now = Date.now()
      onCommit({
        ...current,
        edges: current.edges.map((edge) => {
          if (edge.id !== edgeId) {
            return edge
          }
          const updated: EdgeRecord = {
            ...edge,
            label: style.label,
            description: nextDescription,
            path: style.path,
            color: style.color,
            direction: style.direction,
            updatedAt: now,
          }
          if ('strokeWidth' in style) {
            if (nextStrokeWidth !== undefined) {
              updated.strokeWidth = nextStrokeWidth
            } else {
              delete updated.strokeWidth
            }
          }
          if ('strokePattern' in style) {
            if (nextStrokePattern !== undefined) {
              updated.strokePattern = nextStrokePattern
            } else {
              delete updated.strokePattern
            }
          }
          if ('strokeOpacity' in style) {
            if (nextStrokeOpacity !== undefined) {
              updated.strokeOpacity = nextStrokeOpacity
            } else {
              delete updated.strokeOpacity
            }
          }
          if ('strokeFinish' in style) {
            if (nextStrokeFinish !== undefined) {
              updated.strokeFinish = nextStrokeFinish
            } else {
              delete updated.strokeFinish
            }
          }
          if ('labelTypography' in style) {
            if (nextLabelTypography !== undefined) {
              updated.labelTypography = nextLabelTypography
            } else {
              delete updated.labelTypography
            }
          }
          if ('sourceAnchor' in style) {
            if (nextSourceAnchor !== undefined) {
              updated.sourceAnchor = { ...nextSourceAnchor }
            } else {
              delete updated.sourceAnchor
            }
          }
          if ('targetAnchor' in style) {
            if (nextTargetAnchor !== undefined) {
              updated.targetAnchor = { ...nextTargetAnchor }
            } else {
              delete updated.targetAnchor
            }
          }
          if ('avoidObstacles' in style) {
            if (nextAvoidObstacles !== undefined) {
              updated.avoidObstacles = nextAvoidObstacles
            } else {
              delete updated.avoidObstacles
            }
          }
          if ('layer' in style) {
            if (nextLayer !== undefined) {
              updated.layer = nextLayer
            } else {
              delete updated.layer
            }
          }
          return updated
        }),
      })
    },
    [onCommit],
  )

  const handleAddCardLink = useCallback(
    (sourceNodeId: string, target: LinkTargetOption) => {
      const current = snapshotRef.current
      const sourceNode = current.nodes.find((node) => node.id === sourceNodeId)
      if (!sourceNode || target.targetId === sourceNodeId) return
      const now = Date.now()
      const nextLinks = upsertCardLink(sourceNode.cardLinks, {
        targetKind: target.targetKind,
        targetId: target.targetId,
        targetCanvasId: target.targetCanvasId,
        label: target.name,
        origin: 'explicit',
        createdAt: now,
      })
      onCommit({
        ...current,
        nodes: current.nodes.map((node) =>
          node.id === sourceNodeId
            ? { ...node, cardLinks: nextLinks, updatedAt: now }
            : node,
        ),
      })
      showNotice(`Vínculo adicionado para "${target.name}".`)
    },
    [onCommit, showNotice],
  )

  const handleRemoveCardLink = useCallback(
    (sourceNodeId: string, linkId: string) => {
      const current = snapshotRef.current
      const sourceNode = current.nodes.find((node) => node.id === sourceNodeId)
      if (!sourceNode || !sourceNode.cardLinks) return
      const now = Date.now()
      const nextLinks = removeCardLinkById(sourceNode.cardLinks, linkId)
      onCommit({
        ...current,
        nodes: current.nodes.map((node) => {
          if (node.id !== sourceNodeId) return node
          const updated: NodeRecord = { ...node, updatedAt: now }
          if (nextLinks.length > 0) {
            updated.cardLinks = nextLinks
          } else {
            delete updated.cardLinks
          }
          return updated
        }),
      })
      showNotice('Vínculo removido.')
    },
    [onCommit, showNotice],
  )

  const handleConvertEdgeToLink = useCallback(
    (edge: EdgeRecord, direction: 'source-to-target' | 'target-to-source') => {
      const current = snapshotRef.current
      const fromId = direction === 'source-to-target' ? edge.source : edge.target
      const toId = direction === 'source-to-target' ? edge.target : edge.source
      const sourceNode = current.nodes.find((node) => node.id === fromId)
      if (!sourceNode) return
      const targetNode = current.nodes.find((node) => node.id === toId)
      const targetGroup = targetNode ? undefined : current.groups.find((group) => group.id === toId)
      if (!targetNode && !targetGroup) return
      const nextNodes = targetGroup
        ? convertEdgeToCardLink(current.nodes, fromId, targetGroup.id, edge, {
            targetKind: 'group',
            targetLabel: targetGroup.name,
            targetCanvasId: targetGroup.canvasId,
          })
        : convertEdgeToCardLink(current.nodes, fromId, targetNode!.id, edge)
      onCommit({
        ...current,
        nodes: nextNodes,
      })
      const displayName = targetGroup ? targetGroup.name : getNodeDisplayName(targetNode!)
      showNotice(`Vínculo criado para "${displayName}".`)
    },
    [onCommit, showNotice],
  )

  const handleConfirmCreateCardLink = useCallback(
    (target: LinkTargetOption) => {
      if (!pendingCardLinkPoint) return
      const current = snapshotRef.current
      const now = Date.now()
      const maxZ = current.nodes.reduce((acc, node) => Math.max(acc, node.zIndex), 0)
      const newNode: ReferenceCard = {
        id: crypto.randomUUID(),
        canvasId: current.canvas.id,
        type: 'reference',
        position: {
          x: Math.round(pendingCardLinkPoint.x),
          y: Math.round(pendingCardLinkPoint.y),
        },
        width: 220,
        height: 56,
        zIndex: maxZ + 1,
        schemaVersion: 1,
        createdAt: now,
        updatedAt: now,
        data: {
          title: target.name,
          targetCanvasId: target.targetCanvasId,
          targetKind: target.targetKind,
          targetId: target.targetId,
        },
      }
      onCommit({
        ...current,
        nodes: [...current.nodes, newNode],
      })
      setPendingCardLinkPoint(null)
      selectSingleNode(newNode.id)
      showNotice(`Cartão de vínculo criado para "${target.name}".`)
    },
    [pendingCardLinkPoint, onCommit, selectSingleNode, showNotice],
  )

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      const current = snapshotRef.current
      setEdgeWidthPreview((prev) => (prev?.edgeId === edgeId ? null : prev))
      setEdgeOpacityPreview((prev) => (prev?.edgeId === edgeId ? null : prev))
      setEdgeColorPreview((prev) => (prev?.edgeId === edgeId ? null : prev))
      const preservedNodes = preserveCardLinksOnDeletedEdges(
        current.nodes,
        new Set([edgeId]),
      )
      onCommit({
        ...current,
        nodes: preservedNodes,
        edges: current.edges.filter((edge) => edge.id !== edgeId),
      })
      selectSingleEdge(null)
      boardRef.current?.focus()
    },
    [onCommit, selectSingleEdge],
  )

  const openInsertMenuAt = useCallback(
    (screen: Position) => {
      setInsertMenu({ screen, flow: reactFlow.screenToFlowPosition(screen) })
    },
    [reactFlow],
  )

  const handlePaneContextMenu = useCallback(
    (event: React.MouseEvent | MouseEvent) => {
      if (editingNodeId !== null || pendingDeleteNodeId !== null || pendingDeleteSubcanvasId !== null) {
        return
      }
      event.preventDefault()
      openInsertMenuAt({ x: event.clientX, y: event.clientY })
    },
    [editingNodeId, pendingDeleteNodeId, pendingDeleteSubcanvasId, openInsertMenuAt],
  )

  const handleInsertMenuSelect = useCallback(
    (action: InsertMenuAction) => {
      const targetFlow = insertMenu?.flow ?? getViewportCenterFlow()
      setInsertMenu(null)
      if (action === 'text') {
        openDraftNoteAt(targetFlow)
      } else if (action === 'image') {
        openImagePicker({ x: Math.round(targetFlow.x), y: Math.round(targetFlow.y) })
      } else if (action.startsWith('shape:')) {
        handleCreateShape(action.slice(6) as ShapeKind, buildDefaultFlowRect(targetFlow, action.slice(6) as ShapeKind))
      } else if (action === 'subcanvas' || action === 'reference') {
        onInsert(action, { x: Math.round(targetFlow.x), y: Math.round(targetFlow.y) })
      } else if (action === 'card-link') {
        setPendingCardLinkPoint({ x: Math.round(targetFlow.x), y: Math.round(targetFlow.y) })
      }
    },
    [insertMenu, getViewportCenterFlow, openDraftNoteAt, openImagePicker, handleCreateShape, onInsert],
  )

  // Atalhos de teclado do quadro
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || exportOpenRef.current) {
        return
      }

      if (event.key === 'Escape' && (cancelActiveResize() || cancelActiveGroupResize() || cancelActiveGroupDrag())) {
        event.preventDefault()
        event.stopPropagation()
        return
      }

      if (editingNodeId !== null || isEditableElement(event.target)) {
        return
      }

      const isInteractiveControl =
        event.target instanceof HTMLElement &&
        event.target.closest('button, a, [role="button"]') !== null

      if (
        event.key === ' ' &&
        !event.repeat &&
        !pendingDeleteNodeId && !pendingDeleteSubcanvasId &&
        !insertMenu &&
        !isInteractiveControl
      ) {
        event.preventDefault()
        setSpacePanning(true)
        return
      }

      if (event.key === 'Escape') {
        if (pendingDeleteNodeId || pendingDeleteSubcanvasId) {
          event.preventDefault()
          setPendingDeleteNodeId(null)
          return
        }
        if (insertMenu) {
          event.preventDefault()
          setInsertMenu(null)
          return
        }
        if (styleBrush !== null) {
          event.preventDefault()
          setStyleBrush(null)
          showNotice('Pincel de estilo desativado.')
          return
        }
        if (connectState) {
          event.preventDefault()
          setConnectState(null)
          setTool('select')
          return
        }
        if (tool !== 'select') {
          event.preventDefault()
          cancelImagePicker()
          setShapeAnchor(null)
          setTool('select')
          return
        }
        if (selectedPropertyNode) {
          event.preventDefault()
          setPropertiesOpen(false)
          return
        }
        if (selectedEdgeId || selectedGroupId || selectedNodeIds.length > 0) {
          event.preventDefault()
          clearSelection()
        }
        return
      }

      if (pendingDeleteNodeId || pendingDeleteSubcanvasId || insertMenu) {
        return
      }

      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
        if (tool === 'shape') {
          setShapeAnchor(null)
          setTool('select')
        }
        const rect = boardRef.current?.getBoundingClientRect()
        const screenAnchor =
          pointerClientRef.current ??
          (rect
            ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
            : { x: 640, y: 360 })
        openInsertMenuAt(screenAnchor)
        return
      }

      // Fluxo por teclado no modo Conectar (Tab + Enter)
      if (tool === 'connect') {
        const eligible = snapshot.nodes
        if (eligible.length < 2) {
          return
        }
        if (event.key === 'Tab') {
          event.preventDefault()
          const direction = event.shiftKey ? -1 : 1
          if (!connectState) {
            const first = eligible[0]
            if (first) {
              setConnectState({ sourceNodeId: first.id, sourceHandle: 'right' })
            }
            return
          }
          const targets = eligible.filter((n) => n.id !== connectState.sourceNodeId)
          if (targets.length === 0) {
            return
          }
          const currentIdx = targets.findIndex((n) => n.id === connectState.keyboardTargetId)
          const nextIdx =
            currentIdx === -1
              ? direction > 0
                ? 0
                : targets.length - 1
              : (currentIdx + direction + targets.length) % targets.length
          const nextTarget = targets[nextIdx]
          if (nextTarget) {
            setConnectState({
              ...connectState,
              keyboardTargetId: nextTarget.id,
            })
          }
          return
        }

        if (event.key === 'Enter') {
          event.preventDefault()
          if (!connectState) {
            const preferred =
              (selectedNodeIds[0]
                ? eligible.find((n) => n.id === selectedNodeIds[0])
                : undefined) ?? eligible[0]
            if (preferred) {
              setConnectState({ sourceNodeId: preferred.id, sourceHandle: 'right' })
            }
            return
          }
          if (connectState.keyboardTargetId) {
            commitConnection(connectState.sourceNodeId, connectState.keyboardTargetId)
          }
          return
        }
      }

      // Inserir no centro da vista com Enter quando ferramenta de inserção está ativa
      if (event.key === 'Enter' && !isInteractiveControl) {
        if (tool === 'text') {
          event.preventDefault()
          openDraftNoteAt(getViewportCenterFlow())
          return
        }
        if (tool === 'image') {
          event.preventDefault()
          const center = getViewportCenterFlow()
          setTool('select')
          openImagePicker({ x: Math.round(center.x), y: Math.round(center.y) })
          return
        }
        if (tool === 'subcanvas' || tool === 'reference') {
          event.preventDefault()
          const center = getViewportCenterFlow()
          setTool('select')
          onInsert(tool, { x: Math.round(center.x), y: Math.round(center.y) })
          return
        }

        // Enter no elemento selecionado: editar nota ou abrir subcanvas/referência
        if (selectedNodeIds.length === 1) {
          const active = snapshot.nodes.find((n) => n.id === selectedNodeIds[0])
          if (active?.type === 'text' || active?.type === 'image') {
            event.preventDefault()
            handleStartEdit(active.id)
            return
          }
          if (active?.type === 'subcanvas' || active?.type === 'reference') {
            event.preventDefault()
            navigateToCanvas(active.data.targetCanvasId, active.id)
            return
          }
        }
      }

      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'd'
      ) {
        if (
          draftNode === null &&
          resizePreview === null &&
          resizeSessionRef.current === null &&
          !selectedEdgeId &&
          selectedNodeIds.length === 1
        ) {
          const activeId = selectedNodeIds[0]
          if (activeId) {
            event.preventDefault()
            handleDuplicateNode(activeId)
            return
          }
        }
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (
          draftNode !== null ||
          resizePreview !== null ||
          resizeSessionRef.current !== null
        ) {
          return
        }
        if (selectedEdgeId) {
          event.preventDefault()
          handleDeleteEdge(selectedEdgeId)
          return
        }
        if (selectedNodeIds.length === 1) {
          const active = snapshot.nodes.find((n) => n.id === selectedNodeIds[0])
          if (active) {
            event.preventDefault()
            handleDeleteNode(active.id)
          }
        }
      }
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') {
        setSpacePanning(false)
      }
    }

    const handleBlur = () => {
      setSpacePanning(false)
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', handleBlur)
    }
  }, [
    cancelActiveResize,
    cancelActiveGroupResize,
    cancelActiveGroupDrag,
    editingNodeId,
    draftNode,
    resizePreview,
    pendingDeleteNodeId,
    insertMenu,
    connectState,
    tool,
    selectedPropertyNode,
    selectedEdgeId,
    selectedGroupId,
    selectedNodeIds,
    snapshot.nodes,
    openInsertMenuAt,
    clearSelection,
    commitConnection,
    openDraftNoteAt,
    openImagePicker,
    cancelImagePicker,
    getViewportCenterFlow,
    onInsert,
    handleStartEdit,
    navigateToCanvas,
    handleDeleteEdge,
    handleDuplicateNode,
    handleDeleteNode,
  ])

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      pointerClientRef.current = { x: event.clientX, y: event.clientY }
      if (pointerFrame.current !== null) return
      pointerFrame.current = requestAnimationFrame(() => {
        pointerFrame.current = null
        const point = pointerClientRef.current
        const bloom = bloomRef.current
        if (!point || !bloom) return
        const rect = bloom.getBoundingClientRect()
        bloom.style.setProperty('--bloom-x', (point.x - rect.left) + 'px')
        bloom.style.setProperty('--bloom-y', (point.y - rect.top) + 'px')
        bloom.dataset.visible = 'true'
        if (tool === 'connect') {
          const pointerFlow = reactFlow.screenToFlowPosition(point)
          setConnectState(prev => prev ? { ...prev, pointerFlow } : null)
        }
      })
    },
    [tool, reactFlow],
  )

  const handlePointerLeave = useCallback(() => {
    pointerClientRef.current = null
    if (bloomRef.current) bloomRef.current.dataset.visible = 'false'
  }, [])

  const getPasteTargetFlowPoint = useCallback((): Position => {
    const pointer = pointerClientRef.current
    if (pointer) {
      return reactFlow.screenToFlowPosition(pointer)
    }
    return getViewportCenterFlow()
  }, [getViewportCenterFlow, reactFlow])

  useEffect(() => {
    const handleWindowPaste = (event: ClipboardEvent) => {
      if (
        editingNodeId !== null ||
        pendingImageBatch !== null ||
        remoteImageFailure !== null ||
        pendingDeleteNodeId !== null ||
        pendingDeleteSubcanvasId !== null ||
        isEditableEventTarget(event.target) ||
        isEditableEventTarget(document.activeElement)
      ) {
        return
      }
      const files = extractImageFilesFromDataTransfer(event.clipboardData)
      if (files.length === 0) {
        return
      }
      event.preventDefault()
      importImageFiles(files, getPasteTargetFlowPoint())
    }

    window.addEventListener('paste', handleWindowPaste)
    return () => {
      window.removeEventListener('paste', handleWindowPaste)
    }
  }, [
    editingNodeId,
    pendingImageBatch,
    remoteImageFailure,
    pendingDeleteNodeId,
    pendingDeleteSubcanvasId,
    getPasteTargetFlowPoint,
    importImageFiles,
  ])

  const handleBoardDragOver = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      if (
        editingNodeId !== null ||
        pendingImageBatch !== null ||
        remoteImageFailure !== null ||
        !hasPotentialWebImageDrag(event.dataTransfer)
      ) {
        return
      }
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    },
    [editingNodeId, pendingImageBatch, remoteImageFailure],
  )

  const handleBoardDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      if (
        editingNodeId !== null ||
        pendingImageBatch !== null ||
        remoteImageFailure !== null ||
        isEditableEventTarget(event.target)
      ) {
        return
      }
      const point = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
      const files = extractImageFilesFromDataTransfer(event.dataTransfer)
      if (files.length > 0) {
        event.preventDefault()
        importImageFiles(files, point)
        return
      }
      const urls = extractWebImageUrlsFromDataTransfer(event.dataTransfer)
      if (urls.length > 0) {
        event.preventDefault()
        importImageWebUrls(urls, point)
      }
    },
    [
      editingNodeId,
      pendingImageBatch,
      remoteImageFailure,
      reactFlow,
      importImageFiles,
      importImageWebUrls,
    ],
  )

  const isPanMode = tool === 'pan' || spacePanning
  const cursorState = isPanMode
    ? 'pan'
    : tool === 'text' ||
        tool === 'image' ||
        tool === 'shape' ||
        tool === 'subcanvas' ||
        tool === 'reference' ||
        tool === 'connect'
      ? 'crosshair'
      : 'default'

  const selectedEdge = useMemo(
    () => (selectedEdgeId ? snapshot.edges.find((e) => e.id === selectedEdgeId) ?? null : null),
    [selectedEdgeId, snapshot.edges],
  )

  // Keep both endpoints clear of the inspector without saving a temporary pan.
  const inspectorViewport = useRef<FlowViewport | null>(null)
  const edgeSource = selectedEdge?.source
  const edgeTarget = selectedEdge?.target
  useLayoutEffect(() => {
    const board = boardRef.current
    if (!board || !edgeSource || !edgeTarget) return
    const dock = board.querySelector('.nexora-inspector-dock')
    const source = board.querySelector(`[data-testid="node-${escapeSelector(edgeSource)}"]`)
    const target = board.querySelector(`[data-testid="node-${escapeSelector(edgeTarget)}"]`)
    if (!dock || !source || !target) return
    const a = source.getBoundingClientRect()
    const b = target.getBoundingClientRect()
    const overlap = Math.max(a.right, b.right) - dock.getBoundingClientRect().left + 12
    const room = Math.min(a.left, b.left) - board.getBoundingClientRect().left - 12
    const shift = Math.min(overlap, room)
    if (shift <= 0) return
    const original = reactFlow.getViewport()
    const temporary = { ...original, x: original.x - shift }
    inspectorViewport.current = temporary
    void reactFlow.setViewport(temporary)
    return () => {
      const current = reactFlow.getViewport()
      inspectorViewport.current = null
      if (current.x === temporary.x && current.y === original.y && current.zoom === original.zoom) {
        void reactFlow.setViewport(original)
      }
    }
  }, [edgeSource, edgeTarget, reactFlow])

  const selectedEdgeSourceName = useMemo(() => {
    if (!selectedEdge) return ''
    const node = snapshot.nodes.find((n) => n.id === selectedEdge.source)
    if (node) return getNodeLabel(node)
    const group = snapshot.groups.find((g) => g.id === selectedEdge.source)
    return group ? `Grupo: ${group.name}` : selectedEdge.source
  }, [selectedEdge, snapshot.nodes, snapshot.groups])

  const selectedEdgeTargetName = useMemo(() => {
    if (!selectedEdge) return ''
    const node = snapshot.nodes.find((n) => n.id === selectedEdge.target)
    if (node) return getNodeLabel(node)
    const group = snapshot.groups.find((g) => g.id === selectedEdge.target)
    return group ? `Grupo: ${group.name}` : selectedEdge.target
  }, [selectedEdge, snapshot.nodes, snapshot.groups])

  const pendingDeleteNode = useMemo(() => {
    if (!pendingDeleteNodeId) {
      return null
    }
    const found = snapshot.nodes.find((n) => n.id === pendingDeleteNodeId)
    return found && canDeleteNode(found) ? found : null
  }, [pendingDeleteNodeId, snapshot.nodes])

  const pendingDeleteEdgeCount = useMemo(() => {
    if (!pendingDeleteNode) {
      return 0
    }
    return snapshot.edges.filter(
      (edge) => edge.source === pendingDeleteNode.id || edge.target === pendingDeleteNode.id,
    ).length
  }, [pendingDeleteNode, snapshot.edges])

  const statusInstruction = useMemo(() => {
    if (notice) {
      return notice
    }
    if (styleBrush !== null) {
      return 'Pincel de estilo ativo. Clique em um cartão do mesmo tipo para aplicar. Esc cancela.'
    }
    if (tool === 'image') {
      return 'Clique no quadro ou pressione Enter para escolher uma imagem. Esc cancela.'
    }
    if (tool === 'text' || tool === 'subcanvas' || tool === 'reference') {
      return 'Clique no quadro ou pressione Enter para inserir no centro. Esc cancela.'
    }
    if (tool === 'connect') {
      return connectState
        ? 'Escolha o destino da conexão ou use Tab e Enter. Esc cancela.'
        : 'Escolha a origem da conexão ou use Tab e Enter. Esc cancela.'
    }
    return null
  }, [notice, tool, connectState])

  // Prévia tracejada laranja durante conexão por clique ou teclado
  const connectPreviewLine = useMemo(() => {
    if (tool !== 'connect' || !connectState) {
      return null
    }
    const sourceNode = allNodesWithDraft.find((n) => n.id === connectState.sourceNodeId)
    if (!sourceNode) {
      return null
    }
    const targetNode = connectState.keyboardTargetId
      ? allNodesWithDraft.find((n) => n.id === connectState.keyboardTargetId)
      : undefined

    let startFlow = getHandleAnchorPosition(sourceNode, connectState.sourceHandle)
    let endFlow: Position | undefined = connectState.pointerFlow

    if (targetNode) {
      const handles = chooseHandlesBetween(sourceNode, targetNode)
      startFlow = getHandleAnchorPosition(sourceNode, handles.sourceHandle)
      endFlow = getHandleAnchorPosition(targetNode, handles.targetHandle)
    }

    if (!endFlow) {
      return null
    }

    const startScreen = reactFlow.flowToScreenPosition(startFlow)
    const endScreen = reactFlow.flowToScreenPosition(endFlow)
    const rect = boardRef.current?.getBoundingClientRect()
    if (!rect) {
      return null
    }

    return {
      x1: startScreen.x - rect.left,
      y1: startScreen.y - rect.top,
      x2: endScreen.x - rect.left,
      y2: endScreen.y - rect.top,
    }
  }, [tool, connectState, allNodesWithDraft, reactFlow, zoom])

  const zoomPercent = Math.round(zoom * 100)

  const applyButtonZoom = useCallback(
    (getNextZoom: (baseZoom: number) => number, animatedDuration: number) => {
      const baseZoom = targetZoomRef.current ?? reactFlow.getViewport().zoom
      const nextZoom = getNextZoom(baseZoom)
      const duration = prefersReducedMotion() ? 0 : animatedDuration

      if (duration === 0) {
        zoomSeqRef.current += 1
        targetZoomRef.current = null
        void reactFlow.zoomTo(nextZoom, { duration: 0 })
        commitCurrentViewport()
        return
      }

      if (targetZoomRef.current === nextZoom) {
        return
      }

      const seq = ++zoomSeqRef.current
      targetZoomRef.current = nextZoom
      void reactFlow.zoomTo(nextZoom, { duration }).then((completed) => {
        if (zoomSeqRef.current !== seq) {
          return
        }
        targetZoomRef.current = null
        if (completed) {
          commitCurrentViewport()
        }
      })
    },
    [reactFlow, commitCurrentViewport],
  )

  const handleZoomOut = useCallback(() => {
    applyButtonZoom(
      (baseZoom) => Math.max(MIN_ZOOM, Math.round((baseZoom - ZOOM_STEP) * 100) / 100),
      140,
    )
  }, [applyButtonZoom])

  const handleZoomIn = useCallback(() => {
    applyButtonZoom(
      (baseZoom) => Math.min(MAX_ZOOM, Math.round((baseZoom + ZOOM_STEP) * 100) / 100),
      140,
    )
  }, [applyButtonZoom])

  const handleResetZoom = useCallback(() => {
    applyButtonZoom(() => 1, 160)
  }, [applyButtonZoom])

  const handleMove = useCallback((event: MouseEvent | TouchEvent | null, vp: FlowViewport) => {
    if (event) {
      targetZoomRef.current = null
      zoomSeqRef.current += 1
    }
    setZoom((prev) => {
      if (prev === vp.zoom) {
        return prev
      }
      if (
        !connectPreviewActiveRef.current &&
        Math.round(prev * 100) === Math.round(vp.zoom * 100)
      ) {
        return prev
      }
      return vp.zoom
    })
  }, [])

  const handleMoveEnd = useCallback(
    (event: MouseEvent | TouchEvent | null, vp: FlowViewport) => {
      setZoom((prev) => (prev === vp.zoom ? prev : vp.zoom))
      if (event) {
        targetZoomRef.current = null
        zoomSeqRef.current += 1
      }
      const temporary = inspectorViewport.current
      if (!event && temporary && vp.x === temporary.x && vp.y === temporary.y && vp.zoom === temporary.zoom) return
      if (targetZoomRef.current === null) {
        onViewport({ x: vp.x, y: vp.y, zoom: vp.zoom })
      }
    },
    [onViewport],
  )

  return (
    <div
      ref={boardRef}
      tabIndex={0}
      aria-label={`Canvas ${snapshot.canvas.name}`}
      data-testid="nexora-board"
      data-node-count={flowNodes.length}
      data-edge-count={flowEdges.length}
      data-virtualized={isVirtualized ? 'true' : 'false'}
      data-cursor={cursorState}
      data-resize-direction={resizePreview?.handle}
      className="nexora-board"
      onPointerDownCapture={() => {
        preClickSelectionRef.current = selectedNodeIdsRef.current
      }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onDragOver={handleBoardDragOver}
      onDrop={handleBoardDrop}
    >


      {connectPreviewLine && (() => {
        const defaultPath = getDefaultEdgePath(isDemoSnapshot(snapshot))
        const { x1, y1, x2, y2 } = connectPreviewLine
        const midX = (x1 + x2) / 2
        const previewD =
          defaultPath === 'bezier'
            ? `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
            : defaultPath === 'orthogonal' || defaultPath === 'rounded'
              ? `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`
              : `M ${x1} ${y1} L ${x2} ${y2}`
        return (
          <svg className="nexora-connect-preview" aria-hidden="true">
            <path
              d={previewD}
              fill="none"
              stroke="#EF4E03"
              strokeWidth="1.5"
              strokeDasharray="6 4"
              strokeLinecap="round"
            />
          </svg>
        )
      })()}

      <ReactFlow<BoardNode, BoardEdgeType>
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultViewport={snapshot.canvas.viewport}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        onlyRenderVisibleElements={isVirtualized}
        connectionMode={ConnectionMode.Loose}
        connectionLineType={(() => {
          const pref = getDefaultEdgePath(isDemoSnapshot(snapshot))
          if (pref === 'straight') return ConnectionLineType.Straight
          if (pref === 'rounded') return ConnectionLineType.SmoothStep
          if (pref === 'orthogonal') return ConnectionLineType.Step
          return ConnectionLineType.Bezier
        })()}
        connectionLineStyle={{
          stroke: '#EF4E03',
          strokeWidth: 1.5,
          strokeDasharray: '6 4',
        }}
        panOnDrag={isPanMode}
        selectionOnDrag={!isPanMode && tool === 'select'}
        selectionMode={SelectionMode.Partial}
        selectionKeyCode={null}
        multiSelectionKeyCode="Shift"
        deleteKeyCode={null}
        nodesFocusable={editingNodeId === null}
        edgesFocusable={editingNodeId === null}
        proOptions={{ hideAttribution: true }}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onNodeDragStop={handleNodeDragStop}
        onConnect={handleConnect}
        onPaneClick={handlePaneClick}
        onPaneContextMenu={handlePaneContextMenu}
        onNodeClick={handleNodeClick}
        onEdgeClick={handleEdgeClick}
        onMove={handleMove}
        onMoveEnd={handleMoveEnd}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1.5}
          color="#3A3A38"
        />
        <div ref={bloomRef} className="nexora-board-bloom" aria-hidden="true">
          <Background id="lit-dots" variant={BackgroundVariant.Dots} gap={24} size={1.5} color="#ACA9A2" />
        </div>
      </ReactFlow>

      {resizePreview && <ResizeDimensions preview={resizePreview} />}

      {snapGuides.length > 0 && (() => {
        const vp = reactFlow.getViewport()
        return (
          <svg
            className="nexora-snap-guides"
            aria-hidden="true"
            data-testid="snap-guides"
          >
            {snapGuides.map((guide, idx) =>
              guide.axis === 'x' ? (
                <line
                  key={`x-${idx}-${guide.position}`}
                  x1={guide.position * vp.zoom + vp.x}
                  y1={guide.start * vp.zoom + vp.y}
                  x2={guide.position * vp.zoom + vp.x}
                  y2={guide.end * vp.zoom + vp.y}
                  stroke="#EF4E03"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                  data-guide-axis="x"
                  data-guide-pos={guide.position}
                />
              ) : (
                <line
                  key={`y-${idx}-${guide.position}`}
                  x1={guide.start * vp.zoom + vp.x}
                  y1={guide.position * vp.zoom + vp.y}
                  x2={guide.end * vp.zoom + vp.x}
                  y2={guide.position * vp.zoom + vp.y}
                  stroke="#EF4E03"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                  data-guide-axis="y"
                  data-guide-pos={guide.position}
                />
              ),
            )}
          </svg>
        )
      })()}

      {snapshot.nodes.length === 0 && !draftNode && tool === 'select' && !insertMenu && (
        <div className="nexora-empty-hint" aria-live="polite">
          <button type="button" onClick={() => {
            const center = getViewportCenterFlow()
            openDraftNoteAt({ x: center.x - DRAFT_NOTE_WIDTH / 2, y: center.y - TITLE_ONLY_DEFAULT_HEIGHT / 2 })
          }}>
            Criar primeira nota
          </button>
          <span>Use / ou o botão direito para inserir outros elementos</span>
        </div>
      )}

      {tool === 'shape' && (
        <ShapeTool
          screenToFlowPosition={reactFlow.screenToFlowPosition}
          onCreate={handleCreateShape}
          onCancel={handleCancelShape}
          anchor={shapeAnchor}
        />
      )}

      {statusInstruction && (
        <div className="nexora-status-pill" role="status" aria-live="polite">
          {statusInstruction}
        </div>
      )}

      <ZoomControls
        zoomPercent={zoomPercent}
        onZoomOut={handleZoomOut}
        onZoomIn={handleZoomIn}
        onResetZoom={handleResetZoom}
      />

      <div
        className="nexora-toolbar-dock"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        <Toolbar tool={tool} onTool={handleToolChange} />
      </div>

      <MinimapControl open={minimapOpen} onToggle={() => setMinimapOpen((prev) => !prev)} />

      <button
        type="button"
        className="nexora-snap-toggle"
        aria-label="Atração à grade e guias"
        aria-pressed={snapEnabled}
        title={
          snapEnabled
            ? 'Desativar atração à grade e guias'
            : 'Ativar atração à grade e guias'
        }
        data-testid="snap-toggle"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={handleToggleSnap}
      >
        <Magnet size={18} strokeWidth={1.5} aria-hidden="true" />
      </button>

      <button
        type="button"
        className="nexora-export-trigger"
        ref={exportTrigger}
        aria-label={onBackup ? 'Exportar canvas ou fazer backup do projeto' : 'Exportar PNG ou PDF'}
        title={onBackup ? 'Exportar PNG, PDF ou backup JSON' : 'Exportar PNG ou PDF'}
        aria-haspopup="dialog"
        data-testid="export-open"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => setExportOpen(true)}
      >
        <ExportIcon size={18} strokeWidth={1.5} aria-hidden="true" />
      </button>

      {exportOpen && (
        <ExportDialog
          onBackup={onBackup}
          snapshot={snapshot}
          selection={{
            nodeIds: selectedNodeIds,
            groupId: selectedGroupId,
            edgeId: selectedEdgeId,
          }}
          onClose={() => {
            setExportOpen(false)
            exportTrigger.current?.focus({ preventScroll: true })
          }}
        />
      )}

      {editingNodeId === null && !selectedEdge && (
        <div
          className="nexora-group-controls-layer"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <GroupControls
            snapshot={snapshot}
            selectedNodeIds={selectedNodeIds}
            selectedGroupId={selectedGroupId}
            onCommit={onCommit}
            onSelectGroup={selectGroup}
            onClear={clearSelection}
            onPreviewGroupStyle={handlePreviewGroupStyle}
          />
        </div>
      )}

      {selectedEdgeIds.length >= 2 && (
        <div
          className="nexora-inspector-dock"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <EdgeBatchStylePanel
            edges={snapshot.edges.filter((e) => selectedEdgeIds.includes(e.id))}
            onApply={handleBatchEdgeStyle}
            onClose={clearSelection}
          />
        </div>
      )}

      {selectedEdgeIds.length < 2 && selectedNodeIds.length >= 2 && !selectedGroupId && (() => {
        const check = isHomogeneousNodeSelection(snapshot.nodes, selectedNodeIds)
        if (!check.homogeneous) return null
        return (
          <div
            className="nexora-inspector-dock nexora-node-inspector-dock"
            data-side={propertiesSide}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <NodeBatchStylePanel
              nodeType={check.nodeType}
              targets={check.targets}
              onApply={handleBatchNodeStyle}
              onClose={clearSelection}
            />
          </div>
        )
      })()}

      {selectedEdge && selectedEdgeIds.length < 2 && (
        <div
          className="nexora-inspector-dock"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <ConnectionInspector
            key={selectedEdge.id}
            source={selectedEdgeSourceName}
            target={selectedEdgeTargetName}
            value={{
              label: selectedEdge.label,
              description: selectedEdge.description ?? '',
              path: selectedEdge.path,
              color: selectedEdge.color,
              direction: selectedEdge.direction,
              ...(selectedEdge.strokeWidth !== undefined
                ? { strokeWidth: selectedEdge.strokeWidth }
                : {}),
              ...(selectedEdge.strokePattern !== undefined
                ? { strokePattern: selectedEdge.strokePattern }
                : {}),
              ...(selectedEdge.strokeOpacity !== undefined
                ? { strokeOpacity: selectedEdge.strokeOpacity }
                : {}),
              ...(selectedEdge.strokeFinish !== undefined
                ? { strokeFinish: selectedEdge.strokeFinish }
                : {}),
              ...(selectedEdge.labelTypography !== undefined
                ? { labelTypography: selectedEdge.labelTypography }
                : {}),
              ...(selectedEdge.sourceAnchor !== undefined
                ? { sourceAnchor: selectedEdge.sourceAnchor }
                : {}),
              ...(selectedEdge.targetAnchor !== undefined
                ? { targetAnchor: selectedEdge.targetAnchor }
                : {}),
              ...(selectedEdge.avoidObstacles !== undefined
                ? { avoidObstacles: selectedEdge.avoidObstacles }
                : {}),
              ...(selectedEdge.layer !== undefined
                ? { layer: selectedEdge.layer }
                : {}),
            }}
            onChange={(nextStyle) => handleEdgeUpdate(selectedEdge.id, nextStyle)}
            onPreviewColor={(color) => setEdgeColorPreview(
              color !== null ? { edgeId: selectedEdge.id, color } : null,
            )}
            onPreviewWidth={(width) => {
              setEdgeWidthPreview(
                width !== null ? { edgeId: selectedEdge.id, width } : null,
              )
            }}
            onPreviewOpacity={(opacity) => {
              setEdgeOpacityPreview(
                opacity !== null ? { edgeId: selectedEdge.id, opacity } : null,
              )
            }}
            hasManualRoute={selectedEdge.path === 'bezier' ? Boolean(selectedEdge.bezierControls) :
              (selectedEdge.path === 'orthogonal' || selectedEdge.path === 'rounded') && Boolean(selectedEdge.manualRoute)}
            onResetRoute={() => selectedEdge.path === 'bezier'
              ? handleBezierChange(selectedEdge.id, undefined)
              : handleRoute(selectedEdge.id, undefined)}
            onConvertToLink={(direction) => handleConvertEdgeToLink(selectedEdge, direction)}
            canConvertForward={snapshot.nodes.some((node) => node.id === selectedEdge.source)}
            canConvertReverse={snapshot.nodes.some((node) => node.id === selectedEdge.target)}
            hasLinkForward={Boolean(
              snapshot.nodes
                .find((node) => node.id === selectedEdge.source)
                ?.cardLinks?.some(
                  (link) =>
                    link.targetId === selectedEdge.target &&
                    (link.targetKind === 'node' || link.targetKind === 'group'),
                ),
            )}
            hasLinkReverse={Boolean(
              snapshot.nodes
                .find((node) => node.id === selectedEdge.target)
                ?.cardLinks?.some(
                  (link) =>
                    link.targetId === selectedEdge.source &&
                    (link.targetKind === 'node' || link.targetKind === 'group'),
                ),
            )}
            onDelete={() => handleDeleteEdge(selectedEdge.id)}
            onClose={() => {
              setEdgeWidthPreview(null)
              setEdgeOpacityPreview(null)
              setEdgeColorPreview(null)
              selectSingleEdge(null)
            }}
          />
        </div>
      )}

      {selectedPropertyNode && !selectedEdge && (
        <div
          className="nexora-inspector-dock nexora-node-inspector-dock"
          data-side={propertiesSide}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <NodeInspector
            key={selectedPropertyNode.id}
            record={selectedPropertyNode}
            onMove={(position) => commitPositions(new Map([[selectedPropertyNode.id, position]]))}
            onUpdateImage={(changes) => handleUpdateImage(selectedPropertyNode.id, changes)}
            onApplyProperties={(payload) =>
              handleApplyNodeProperties(selectedPropertyNode.id, payload)
            }
            onUpdateTitle={(title) => handleUpdateNodeTitle(selectedPropertyNode.id, title)}
            onUpdateTypography={(typography) => handleUpdateLinkTypography(selectedPropertyNode.id, typography)}
            onUpdateStyle={(patch) => handleUpdateNodeStyle(selectedPropertyNode.id, patch)}
            onResetStyle={() => handleResetNodeStyle(selectedPropertyNode.id)}
            {...(() => {
              void globalDefaultStylesVersion
              const globalDefaults = getGlobalDefaultStyles(isDemoSnapshot(snapshot))
              const resolved = resolveScopedDefaultStyle(selectedPropertyNode.type, {
                canvasDefaults: snapshot.canvas.defaultStyles,
                projectDefaults: projectDefaultStyles,
                globalDefaults,
              })
              return {
                activeDefaultScope: resolved.scope,
                hasCanvasDefault: Boolean(snapshot.canvas.defaultStyles?.[selectedPropertyNode.type]),
                hasProjectDefault: Boolean(projectDefaultStyles?.[selectedPropertyNode.type]),
                hasGlobalDefault: Boolean(globalDefaults[selectedPropertyNode.type]),
                onSetDefaultStyle: (scope: Exclude<StyleDefaultScope, 'system'>) =>
                  handleSetDefaultStyle(selectedPropertyNode.id, scope),
                onClearDefaultStyle: (scope: Exclude<StyleDefaultScope, 'system'>) =>
                  handleClearDefaultStyle(selectedPropertyNode.type, scope),
              }
            })()}
            onBorderPreviewChange={(color) => {
              setBorderPreview(color ? { nodeId: selectedPropertyNode.id, color } : null)
            }}
            onStylePreviewChange={(patch) => {
              setNodeStylePreview(patch ? { nodeId: selectedPropertyNode.id, patch } : null)
            }}
            cardLinks={resolveNodeLinksCallback(selectedPropertyNode)}
            linkTargetOptions={allLinkTargetOptions.filter(
              (option) => option.targetKind !== 'node' || option.targetId !== selectedPropertyNode.id,
            )}
            onAddCardLink={(target) => handleAddCardLink(selectedPropertyNode.id, target)}
            onRemoveCardLink={(linkId) => handleRemoveCardLink(selectedPropertyNode.id, linkId)}
            onOpenCardLink={(link) =>
              handleOpenCardLinkNavigation(
                selectedPropertyNode.id,
                link.targetCanvasId,
                link.targetId,
                link.targetKind,
              )
            }
            onClose={() => {
              setBorderPreview(null)
              setNodeStylePreview(null)
              setPropertiesOpen(false)
              boardRef.current?.focus()
            }}
          />
        </div>
      )}

      {insertMenu && (
        <InsertMenu
          anchor={insertMenu.screen}
          onSelect={handleInsertMenuSelect}
          onClose={() => {
            setInsertMenu(null)
            boardRef.current?.focus()
          }}
        />
      )}

      {pendingCardLinkPoint && (
        <CardLinkDialog
          options={allLinkTargetOptions}
          onConfirm={handleConfirmCreateCardLink}
          onClose={() => {
            setPendingCardLinkPoint(null)
            boardRef.current?.focus()
          }}
        />
      )}

      {pendingDeleteNode && (
        <ConfirmDeleteCardDialog
          node={pendingDeleteNode}
          incidentEdgeCount={pendingDeleteEdgeCount}
          onConfirm={handleConfirmDeleteNode}
          onCancel={() => {
            setPendingDeleteNodeId(null)
            boardRef.current?.focus()
          }}
        />
      )}

      {pendingDeleteSubcanvasId && (() => {
        const node = snapshot.nodes.find((item) => item.id === pendingDeleteSubcanvasId)
        if (node?.type !== 'subcanvas') return null
        return <ConfirmDeleteSubcanvasDialog
          key={node.id}
          canvasName={subcanvasNames[node.data.targetCanvasId] ?? node.data.title}
          onConfirm={() => onDeleteSubcanvas(node.data.targetCanvasId)}
          onCancel={() => {
            setPendingDeleteSubcanvasId(null)
            boardRef.current?.focus({ preventScroll: true })
          }}
        />
      })()}

      {pendingImageBatch && (
        <ConfirmImageBatchDialog
          count={pendingImageBatch.count}
          source={pendingImageBatch.source}
          onConfirm={confirmPendingImageBatch}
          onCancel={() => {
            cancelPendingImageBatch()
            boardRef.current?.focus({ preventScroll: true })
          }}
        />
      )}

      {remoteImageFailure && (
        <RemoteImageErrorDialog
          message={remoteImageFailure.message}
          onChooseLocal={() => {
            chooseLocalFileAfterRemoteFailure()
          }}
          onClose={() => {
            dismissRemoteImageFailure()
            boardRef.current?.focus({ preventScroll: true })
          }}
        />
      )}

      <input
        ref={imageInputRef}
        type="file"
        accept={imageAccept}
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        data-testid="image-file-input"
        onChange={handleImageFileChange}
      />
    </div>
  )
}

export function Board(props: BoardProps) {
  return (
    <ReactFlowProvider>
      <BoardCanvas {...props} />
    </ReactFlowProvider>
  )
}
