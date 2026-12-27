import {
  richTextDocument,
  type CanvasRecord,
  type CanvasSnapshot,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type WorkspaceRecord,
} from '../../../core/domain/canvas'

export const demoIds = {
  workspace: 'mar-de-vidro',
  archipelago: 'mapa-do-arquipelago',
  port: 'porto-das-brumas',
  lighthouse: 'farol-do-norte',
  saltIsland: 'ilha-do-sal',
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
  signalEdge: 'sinaliza',
} as const

const timestamps = { createdAt: 0, updatedAt: 0 }

export const demoWorkspace: WorkspaceRecord = {
  id: demoIds.workspace,
  name: 'Mar de Vidro',
  description: 'Um arquipélago de rotas incertas, portos secretos e antigas alianças.',
  ...timestamps,
}

function canvas(id: string, name: string, parentCanvasId: string | null, description = ''): CanvasRecord {
  return {
    id,
    name,
    parentCanvasId,
    description,
    workspaceId: demoIds.workspace,
    viewport: { x: 0, y: 0, zoom: 1 },
    ...timestamps,
  }
}

function node(canvasId: string, id: string, x: number, y: number, width: number, height: number) {
  return {
    canvasId,
    id,
    position: { x, y },
    width,
    height,
    zIndex: 0,
    schemaVersion: 1 as const,
    ...timestamps,
  }
}

function edge(
  canvasId: string,
  id: string,
  source: string,
  target: string,
  label = '',
  sourceHandle = 'right',
  targetHandle = 'left',
): EdgeRecord {
  return {
    canvasId,
    id,
    source,
    target,
    sourceHandle,
    targetHandle,
    label,
    path: 'rounded',
    direction: 'none',
    color: '#878783',
    ...timestamps,
  }
}

function note(
  base: ReturnType<typeof node>,
  title: string,
  content = '',
  presentation: 'note' | 'free' = 'note',
): Extract<NodeRecord, { type: 'text' }> {
  return { ...base, type: 'text', data: { title, content: richTextDocument(content), presentation } }
}

const { archipelago, port, lighthouse, saltIsland, dock, lighthouseCard, signalEdge } = demoIds
const saltRoute: GroupRecord = {
  id: 'rota-do-sal',
  canvasId: port,
  name: 'Rota do sal',
  schemaVersion: 1,
  ...timestamps,
}

export const demoCanvases: CanvasSnapshot[] = [
  {
    canvas: canvas(archipelago, 'Mapa do arquipélago', null),
    nodes: [
      {
        ...node(archipelago, 'cartao-porto-das-brumas', 470, 220, 260, 200),
        type: 'subcanvas',
        data: { title: 'Porto das Brumas', targetCanvasId: port, description: 'Uma cidade portuária escondida na neblina.' },
      },
      {
        ...node(archipelago, 'cartao-ilha-do-sal', 160, 420, 260, 160),
        type: 'subcanvas',
        data: { title: 'Ilha do Sal', targetCanvasId: saltIsland, description: 'A principal escala das caravanas de sal.' },
      },
    ],
    edges: [edge(archipelago, 'rota-do-arquipelago', 'cartao-ilha-do-sal', 'cartao-porto-das-brumas')],
    groups: [],
  },
  {
    canvas: canvas(port, 'Porto das Brumas', archipelago),
    nodes: [
      {
        ...node(port, 'referencia-ilha-do-sal', 176, 250, 258, 112),
        groupId: saltRoute.id,
        type: 'reference',
        data: { title: 'Ilha do Sal', targetCanvasId: saltIsland, description: 'De lá partem as barcaças de sal.' },
      },
      {
        ...note(
          node(port, 'mercado-das-lanternas', 176, 454, 258, 158),
          'Mercado das Lanternas',
          'Ao cair da tarde, os mercadores acendem uma lanterna para cada barco que ainda não voltou.',
        ),
        groupId: saltRoute.id,
      },
      {
        ...node(port, dock, 550, 284, 350, 295),
        type: 'image',
        data: {
          title: 'Cais Velho',
          description: 'O último barco atracou vazio. A corda ainda estava quente.',
          src: '/cais-velho.jpg',
        },
      },
      {
        ...node(port, lighthouseCard, 1030, 194, 260, 200),
        type: 'subcanvas',
        data: { title: 'Farol do Norte', targetCanvasId: lighthouse },
      },
      note(
        node(port, 'a-ultima-vigilia', 1030, 500, 260, 150),
        'A última vigília',
        'A luz do farol se apagou antes da chegada do barco. Quem deu o sinal de entrada?',
      ),
      note(node(port, 'passagem-dos-recifes', 1044, 134, 220, 28), 'Passagem dos recifes', '', 'free'),
    ],
    edges: [
      edge(port, 'sal-mercado', 'referencia-ilha-do-sal', 'mercado-das-lanternas', '', 'bottom', 'top'),
      edge(port, 'mercado-cais', 'mercado-das-lanternas', dock),
      edge(port, signalEdge, dock, lighthouseCard, 'sinaliza'),
      edge(port, 'farol-vigilia', lighthouseCard, 'a-ultima-vigilia', '', 'bottom', 'top'),
    ],
    groups: [saltRoute],
  },
  {
    canvas: canvas(lighthouse, 'Farol do Norte', port),
    nodes: [
      note(node(lighthouse, 'caderno-da-vigilia', 320, 490, 280, 146), 'Diário do faroleiro', 'A última ronda terminou antes de o barco aparecer.'),
      note(node(lighthouse, 'lente-do-farol', 850, 354, 280, 148), 'Lanterna do farol', 'A chama apagou. O vidro ainda estava quente.'),
      note(node(lighthouse, 'sinais-dos-recifes', 320, 218, 280, 148), 'Escadaria dos recifes', 'A maré baixa revela os degraus talhados na rocha.'),
    ],
    edges: [
      edge(lighthouse, 'vigilia-lente', 'caderno-da-vigilia', 'lente-do-farol'),
      edge(lighthouse, 'lente-recifes', 'sinais-dos-recifes', 'lente-do-farol'),
    ],
    groups: [],
  },
  {
    canvas: canvas(saltIsland, 'Ilha do Sal', archipelago),
    nodes: [note(node(saltIsland, 'barcacas-do-sal', 340, 250, 290, 140), 'Barcaças de sal', 'As barcaças partem com a primeira maré.')],
    edges: [],
    groups: [],
  },
]
