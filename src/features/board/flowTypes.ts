import type { EdgeTypes, NodeTypes } from '@xyflow/react'
import { BoardEdge } from './edges/BoardEdge'
import { ReferenceNode, SubcanvasNode } from './nodes/CanvasLinkNode'
import { GroupNode } from './nodes/GroupNode'
import { ImageNode } from './nodes/ImageNode'
import { ShapeNode } from './nodes/ShapeNode'
import { TextNode } from './nodes/TextNode'

/** Tipos de nó compartilhados pelo editor e pelo palco da exportação visual. */
export const nodeTypes: NodeTypes = {
  text: TextNode,
  image: ImageNode,
  shape: ShapeNode,
  subcanvas: SubcanvasNode,
  reference: ReferenceNode,
  group: GroupNode,
}

export const edgeTypes: EdgeTypes = {
  nexora: BoardEdge,
}
