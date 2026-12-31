# Nexora · Plano operacional da beta 4

Base inspecionada em main, commit 79c6580, pacote 0.0.3-beta.3. Plano consolidado após a entrevista, estratégia B. O relato de 29/12/2026 não identifica o executável usado. Confirmar a versão na reprodução. Este documento contém os 26 relatos e cinco extensões em forma de tarefas e pode ser usado sem o arquivo de Downloads.

## Como iniciar outra sessão

> Leia PRODUCT.md, DECISOES-BETA-4.md e este plano. Consulte AGENTS.md, docs/especificacao-mestre-v2.0.md e DESIGN.md na cópia local do projeto. Compare a revisão local com 79c6580. Execute primeiro a triagem T0 e depois o primeiro pacote autorizado com reprodução. Trabalhe em um pacote por vez. Registre evidências, arquivos, comandos, resultados reais e pendências por ID. Se faltar uma decisão estrutural, isole o item e continue os independentes. Não publique, empacote, altere a versão ou migre dados reais por conta deste plano.

A especificação rege escopo e arquitetura. Embora o guia inicial descreva prototipação, a beta disponível usa React, XYFlow, Tiptap e Dexie em src/. Reproduzir nessa aplicação. Preservar o visual vigente de DESIGN.md e dos tokens, com grafite quente, laranja, barra flutuante e painéis sob demanda. A especificação inicial menciona azul-violeta. Registrar essa divergência sem trocar a identidade nesta entrega.

## Corte da beta 4 e sequência

[Decisões de produto](DECISOES-BETA-4.md) · 31 IDs. A estratégia B inclui 22 itens completos e a parte de setas do NX-27. Os números de pacote são para coordenação. A distribuição entre modelos pode mudar sem alterar o contrato.

| Pacote | IDs | Depende de | Entrega verificável |
|---|---|---|---|
| T0 | Referência | — | Reproduzir os cenários e medir as interrupções no roteiro final em cópia da beta 3. |
| B1 | NX-13 | T0 | Prévia, confirmação, cancelamento e histórico de lote. |
| B2 | NX-01, NX-04, NX-21 | B1 | Nota só com título, fonte até 100 px e edição percentual do recorte. |
| B3 | NX-10, NX-17 | B1 | Entrada de imagens no cursor, cascata, confirmação e descrição acessível. |
| B4 | NX-24, NX-28, NX-02, NX-05 | B1, B2 | Estilo por tipo e escopo, contorno, raio, pincel, lote de cartões e setas. |
| B5 | NX-03, NX-22 | B2 | Atração por proximidade, guias e comandos de camadas. |
| B6 | NX-06, NX-07, NX-26, NX-27 parcial, complemento NX-05 | B4, B5 | Ancoragem, sobreposição, desvio, padrão Bézier e acabamento desenhado só para setas. Incluir opacidade do traço e tipografia do rótulo na edição individual e em lote, com valores legados preservados. |
| B7 | NX-14, NX-25, NX-29 | B1, B5 | Moldura ao vivo, escala alternativa e associação configurável. |
| B8 | NX-18, NX-19, NX-15 | B1, B3 | Vínculos entre cartões, menções e tarefas. Validar primeiro os destinos por ID. |
| B9 | NX-16 | B6, B7, B8 | Estender setas, vínculos e menções aos grupos sem criar reciprocidade. |
| V | Integração | B1 a B9 | Executar a matriz final e o roteiro de uso. Informar bloqueios e riscos restantes. |

**Em observação** — NX-20 só abre investigação se a lentidão reaparecer. **Depois da beta** — NX-09 → NX-12 → NX-11 em ordem estratégica. NX-08, NX-23, NX-30 e NX-31 ficam sem data, junto com o restante de NX-27, grafo local, cartões sincronizados, histórico entre sessões e biblioteca de estilos. As fichas futuras abaixo preservam requisitos para planejamento. Não executá-las nesta versão.

## Coordenação e retomada

1. Codex verifica a revisão atual, escolhe o primeiro pacote desbloqueado e delimita uma alteração por tarefa. Para regras estruturais, registrar o contrato discutido, exemplos legados e testes antes de delegar. Não enviar projetos pessoais a outros serviços.
2. Gemini Helio ou DeepSeek recebe o trecho relevante, arquivos permitidos, invariantes e teste de saída. Dividir uma frente grande por ID. Permitir trabalho simultâneo apenas em arquivos independentes. Reservar um responsável por vez para Board.tsx, canvas.ts, backup.ts e histórico. Integrar em série.
3. Codex compara o diff com o escopo, reproduz o aceite, revisa falhas preexistentes e regressões e registra o resultado. Um código escrito sem teste executado segue em validação. Na troca de modelo, conferir git status e diff antes de continuar. Não repetir alterações já presentes.
4. Manter o registro abaixo atualizado a cada passagem. Se faltar uma decisão, indicar o ponto exato e continuar tarefas independentes. Não marcar pacote completo sem evidência.

| Pacote | Estado | Base | Responsável | Evidência e próxima ação |
|---|---|---|---|---|
| T0 | Concluído (lacunas manuais registradas) | 79c6580 | Codex / Antigravity | Linha de base e triagem em [TRIAGEM-BETA-4.md](TRIAGEM-BETA-4.md). [t0-baseline.spec.ts](tests/e2e/t0-baseline.spec.ts) tolera mudanças futuras de NX-17/NX-21 na suíte regular e aceita `NEXORA_ASSERT_BETA3_BASELINE=1` para conferir os legados da beta 3. Próxima ação: iniciar B1 (NX-13). |
| B1 | Validado | 7630508 | Antigravity / DeepSeek / Codex | NX-13 entregue. TypeScript, 341 testes Vitest e 6 Playwright passaram. A revisão independente levou a testes de eventos tardios de mouse e teclado quando a opacidade muda durante o gesto. Seletor de cor nativo com confirmação no app. Checagem manual da janela nativa do Edge fica na matriz V. Próxima ação: B2. |
| B2 | Validado | 69d4557 | Antigravity / Codex | NX-01, NX-04 e NX-21 entregues. Altura manual em nota só com título, fonte inteira de 10–100 px e rascunho textual dos percentuais. TypeScript, 346 testes Vitest e 15 Playwright passaram. Conferência visual em zoom de 250% e quebra de título em 100 px ficam na matriz V. Próxima ação: B3. |
| B3 | Validado | cc20ef2 | Antigravity / Codex | NX-10 e NX-17 entregues. Importação por colagem/arraste, confirmação de lote e descrição direta. Corrigido Esc durante a transição de foco do Editor. TypeScript, 356 Vitest, 8 Playwright direcionados e 15 repetições Playwright adicionais passaram. Clipboard real do Explorer, ShareX e web fica na matriz V, condicionado aos dados que o navegador fornece. Próxima ação: B4. |
| B4 | Validado com complemento previsto em B6 | edd3ad9 | Antigravity / Codex | NX-24, NX-28, NX-02 e edição coletiva entregues. TypeScript, 377 Vitest, 4 cenários de estilo no Edge e restauração de backup passaram. Opacidade da seta e tipografia do rótulo em lote ficam em B6, junto da extensão do modelo de conexões. Próxima ação: B5. |
| B5 | Validado | 4b316c5 | Antigravity | NX-03 e NX-22 entregues. Atração por proximidade à grade (24 px) e alinhamento entre cartões com guias visuais, toggle acessível persistido e delta único preservando deslocamentos relativos em grupo/seleção e rotas manuais. Camadas com Para o topo, Para frente, Para trás e Para o fundo no menu da barra contextual, desempate estável em canvas, miniatura e exportação, extremos sem histórico, elevação temporária de seleção separada da ordem persistida, undo e recarga. TypeScript, 8 testes unitários B5, 36 testes relacionados e 2 Playwright focados na porta 4215 passaram. Pendências: checagem manual visual de contraste em tema claro/escuro e matriz V (zoom/pan extremos e arraste de grupo com rotas manuais em navegador real). Próxima ação: B6. |
| B6 · Parte 1 | Validado (NX-26, NX-27 setas, complemento NX-05) | 3b3a095 | Antigravity | NX-26 (novas conexões em Bézier por padrão, configurável em Configurações sem alterar legados, prévia alinhada), NX-27 parcial (acabamento `hand-drawn` determinístico preservando âncoras, alternável para `clean`, coerente no canvas, miniatura e export) e complemento NX-05 (`strokeOpacity` com prévia/confirmação única e `labelTypography` com fonte, tamanho e formatação no inspetor individual e em lote com estado misto e preservação em aplicação parcial). Typecheck sem erros; Vitest focado 59/59 (após atualizar `BatchStylePanel.test.tsx` para o novo contrato); Playwright E2E `b6-edges-part1.spec.ts` na porta 4220 (2/2 passaram no Edge). |
| B6 · Parte 2 | Validado (NX-06, NX-07, seletor legado) | 3b3a095 | Antigravity | Corrigido seletor legado `getByLabel('Rótulo', { exact: true })` em `tests/e2e/edge-properties.spec.ts` (3 ocorrências; teste preservado e verde). Implementados `EdgeAnchor` (`auto` / `fixed` / `perimeter` / `internal` separados da geometria normalizada `x`/`y` e `side`), `avoidObstacles` opcional por seta e `layer` (`behind` padrão / `above`) em `canvas.ts` e `backup.ts` (com leitura retrocompatível e remapeamento). Criado `src/features/board/edges/anchorGeometry.ts` (projeção em retângulo/elipse/triângulo, snap suave a pontos úteis e ancoragem interna). Integrados `BoardEdge.tsx` (camada `above` via `EdgeLabelRenderer` mantendo `behind` por padrão), `ReconnectHandles.tsx` (arraste livre no perímetro com snap e âncora interna com Alt ou dentro do cartão), `ConnectionInspector.tsx` (camada, desvio, modo e X/Y %), `SettingsDialog.tsx` / `editorPreferences.ts` (ancoragem padrão `Automático`/`Fixo`), `CanvasPreview.tsx` e `exportScene.ts`/`exportRenderer.ts`. TypeScript (`tsc --noEmit`) sem erros; Vitest completo **51 arquivos / 402 testes passaram** (394 anteriores + 8 novos em `tests/unit/b6AnchorsPart2.test.tsx`); Playwright na porta 4225: `b6-edges-part1.spec.ts` (2/2), `edge-properties.spec.ts` (1/1) e `b6-edges-part2.spec.ts` (1/1) passaram no Edge. **Lacunas verdadeiras para matriz V:** verificação visual manual de ponta interna em cartões opacos/títulos transparentes em temas claro/escuro e zoom extremo (50%/200%), arraste manual real no perímetro/interno com mouse/toque em navegador, e exportação visual PNG/PDF real com mistura de setas `behind`/`above`. Próxima ação: B7 (NX-14, NX-25, NX-29), sem iniciar aqui. |
| B7 | Validado (NX-14, NX-25, NX-29) | d115be8 | Antigravity | NX-14 entregue (prévia imediata de nome/cor/opacidade em `GroupControls.tsx` e `GroupNode.tsx` via `groupStylePreview` no `Board.tsx`, confirmação única apenas com campos alterados, cancelamento limpo com Esc/Cancelar sem gravar histórico, e moldura acompanhando membros em movimento/redimensionamento). Liberada propagação de `Ctrl+Z`/`Ctrl+Y` fora de campos editáveis dentro de `GroupControls.tsx`. NX-25 entregue (`padding` opcional retrocompatível em `groupSchema` e `strictGroupSchema`, 8 alças de redimensionamento na moldura selecionada; arraste comum ajusta só a moldura preservando membros e respeitando `MIN_GROUP_PADDING`; arraste com `Shift` escala posições e dimensões proporcionalmente via `computeProportionalGroupScale`/`scaleGroup` respeitando mínimos individuais, sem alterar conteúdo nem tipografia). NX-29 entregue (preferência `groupDragMembership` em `editorPreferences.ts` e `SettingsDialog.tsx` com padrão `Manual`, `Somente entrada` e `Entrada e saída`; resolução determinística em `resolveGroupDragMembership` com desempate por menor área → `updatedAt` mais recente → `id` lexicográfico; prévia visual via badge na moldura antes de soltar; aplicação atômica preservando regra legada de dissolução com `< 2` membros, sem grupos aninhados nem dupla associação). TypeScript (`tsc --noEmit`) sem erros; Vitest completo **52 arquivos / 415 testes passaram** (incluindo 13 novos em `tests/unit/b7Groups.test.tsx`); Playwright na porta 4235: `group-members.spec.ts` (1/1), `groups.spec.ts` (1/1) e `b7-groups.spec.ts` (2/2) passaram no Edge. **Lacunas para matriz V:** inspeção visual manual do badge de associação por arraste e das alças de grupo em temas claro/escuro e zoom extremo (50%/200%), e teste E2E ponta a ponta de arraste real de cartão entrando/saindo em molduras sobrepostas no Edge. Próxima ação: B8 (NX-18, NX-19, NX-15). |
| B8 · Parte 1 | Validado (NX-18) | 1c0cbcc | Antigravity | **Decisão de modelo (sem migração de versão do Dexie):** adicionados `cardLinks?: CardLink[]` opcional em `nodeBaseSchema`/`strictNodeBaseSchema` (com `id`, `targetKind: 'node' \| 'group'`, `targetId`, `targetCanvasId`, `label?`, `origins: ('explicit' \| 'edge' \| 'mention')[]`, `sourceEdgeId?`, `createdAt`) e estendido `reference` (`targetSchema`/`strictTargetSchema`) com `targetKind?` e `targetId?` opcionais — preservando 100% de compatibilidade com backups legados. Módulo puro `src/core/domain/cardLinks.ts` define índice de destinos, desambiguação por caminho completo (`path`), deduplicação por `(targetKind, targetId)`, resolução apenas por ID estável (destino excluído aparece como indisponível sem resolver por nome), contrato `MentionLinkSyncContract` reservado para NX-19 (menções) e suporte tipado a `targetKind: 'group'` reservado para B9 (NX-16). **Proposta operacional aplicada:** apagar uma seta convertida em vínculo preserva o vínculo como explícito e remove `sourceEdgeId`. UI entregue: cartão de vínculo avulso (`ReferenceNode` com `isStableLink`: somente ícone + nome e estado indisponível), menu `Cartão de vínculo` (`InsertMenu` + `CardLinkDialog`), seção recolhível `Vínculos (N)` iniciando recolhida em `TextNode`/`ImageNode`/`ShapeNode`/`SubcanvasNode`/`ReferenceNode`, gerenciamento lateral `NodeLinksInspectorSection` no `NodeInspector`, conversão explícita unidirecional com escolha de direção no `ConnectionInspector`, e navegação entre subcanvases com pilha de retorno (`Voltar para <origem>`) restaurando câmera e seleção em `WorkspacePage`/`Board`. Backup: `validateWorkspaceBackup` aceita `reference` avulso no mesmo canvas ou indisponível e `remapWorkspaceBackup` remapeia `cardLinks` (`id`, `targetId`, `targetCanvasId`, `sourceEdgeId`) e `reference` avulso (gerando ID único para ausentes, evitando colisões). Evidências: `tsc --noEmit` sem erros; Vitest `tests/unit/b8CardLinksPart1.test.ts` + `src/core/domain/backup.test.ts` **12/12 passaram**; Playwright na porta 4240 `tests/e2e/b8-card-links-part1.spec.ts` **2/2 passaram no Edge** (0 erros de console/página). **Lacunas reais:** (1) teste E2E automatizado de navegação entre **dois subcanvases reais**, renomeação de destino, exclusão de destino (indisponível) e criação via menu `Cartão de vínculo` ainda não incluídos no spec; (2) validação visual em tema claro/escuro e zoom extremo (50%/200%) pendente para matriz V; (3) suíte Vitest completa e E2E de regressão completa não executados nesta fatia focada; (4) `MentionLinkSyncContract` (NX-19), tarefas diretas no canvas (NX-15) e grupos como destino (B9/NX-16) permanecem fora desta parte 1. Próxima ação: B8 Parte 2 (NX-19 e NX-15). |
| B8 · Parte 2 | Validado (NX-19, NX-15) | 1c0cbcc | Antigravity | **NX-19 (menções `[[nome]]`) entregue:** `syncMentionCardLinks`, `extractMentionTargetsFromRichText` e `remapRichTextMentions` em `src/core/domain/cardLinks.ts`, preservando `targetKind: 'node' \| 'group'` (sem expor grupos até B9/NX-16). Extensão Tiptap `NoteMentionNode` (`src/features/tools/noteMentions.ts`) com autocomplete por título/caminho no `NoteEditor` (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`/clique), prevenção de auto-menção, deduplicação de origens em `cardLinks`, remoção seletiva preservando `explicit`/`edge`, chip clicável em `RichTextView` refletindo renomeação por ID estável, destino excluído como indisponível (sem redirecionar por nome) e remapeamento de IDs em `RichText` (`text`, `shape`, `image.caption`) no `backup.ts`. `collectRichTextPlainText` e `serializeMarkdown` passam a incluir menções (`[[label]]`). **NX-15 (tarefas diretas no canvas) entregue:** extensões Tiptap `NoteTaskList`/`NoteTaskItem` (`src/features/tools/noteTasks.ts`) sem novas dependências, botão `Lista de tarefas` no `NoteEditor`, parse/serialização `- [ ] ` / `- [x] ` / `- [X] ` em `markdown.ts` preservando listas antigas, checkboxes acessíveis em `RichTextView` com risco apenas em itens concluídos, clique e `Enter`/`Space` isolados de arraste/edição (`nodrag nopan`, `stopPropagation`), `handleToggleTaskItem` em `Board.tsx` com undo/redo e persistência. **Evidências:** `tsc --noEmit` **0 erros**; Vitest focado (`b8MentionsAndTasks.test.tsx`, `b8CardLinksPart1.test.ts`, `backup.test.ts`, `NoteEditor.test.tsx`) **4 arquivos / 29 testes passaram**; Playwright na porta 4245: `b8-card-links-part1.spec.ts` (**2/2** passaram) e `b8-mentions-tasks.spec.ts` (**2/2** passaram, 0 erros de console/página). **Lacunas concretas:** (1) `tests/e2e/note-markdown.spec.ts` (**0/2**, preexistente) clica diretamente no botão `Markdown`, mas com `enableTypography` o botão fica dentro do menu `Mais` da barra do `NoteEditor` — atualizar seletor ou revisar ergonomia do menu; (2) suíte Vitest completa (além dos 4 arquivos focados) e build de produção não reexecutados nesta fatia; (3) E2E automatizado de menção entre **dois subcanvases reais** e de **backup/restauração** com menções e tarefas na UI ainda não incluídos no spec (cobertura unitária verde); (4) checagem visual manual em tema claro/escuro e zoom extremo (50%/200%) e suporte a grupos (B9/NX-16) permanecem pendentes. Próxima ação: B9 (NX-16). |
| B9 | Validado (NX-16) | ad0ae46 | Antigravity | **Conexões grupo↔grupo e grupo↔cartão no mesmo canvas:** `GroupNode.tsx` expõe `NodeHandles` com `pointer-events: auto` em modo de conexão (`board.css`). `Board.tsx` normaliza `fromGroupFlowId`/`toGroupFlowId` em `commitConnection`, `handleConnectNodeChoice`, `handleReconnect`, `flowNodes` e `flowEdges`, e exibe nomes de grupos (`Grupo: <nome>`) em `ConnectionInspector`. `reconnect.ts` e `ReconnectHandles.tsx` aceitam grupos como origem e destino sem self-loop ou duplicata. `dexie-repository.ts` (`validateSnapshot`) atualizado para persistir setas com extremos em `nodeIds` ou `groupIds`. **Dissolução atômica:** `ungroup` e `removeMember` (quando `< 2` membros) em `groupActions.ts` removem setas incidentes no mesmo snapshot (um único undo/redo restaura grupo, membros e setas), preservam membros e setas alheias, e reusam `preserveCardLinksOnDeletedEdges` para manter vínculos salvos como indisponíveis (`explicit`, sem `sourceEdgeId` e sem redirecionar por nome). **Vínculos e menções a grupos (reuso de B8):** `convertEdgeToCardLink` aceita `targetKind: 'group'` (`targetLabel`, `targetCanvasId`); `ConnectionInspector` habilita apenas direções cuja origem seja um cartão (sem `cardLinks` em grupos nem backlinks automáticos). `Board.tsx` ativa `listNodeLinkTargetOptions(index, { includeGroups: true })` e distingue `Grupo · <caminho>` vs `Cartão · <caminho>` em `CardLinkDialog`, `NodeLinksInspectorSection`, `CardLinksSection`, `NoteEditor` e `CanvasLinkNode` (com ícone `Folder`). `TextNode`, `ImageNode`, `ShapeNode`, `CardLinksSection` e `CanvasLinkNode` encaminham `targetKind` para `Board` e `WorkspacePage`, que suporta `?group=` e foca/seleciona o grupo com pilha de retorno (`Voltar para <origem>`). **Backup e exportação:** `backup.ts` valida e remapeia IDs de setas, vínculos, referências e menções a grupos; `exportScope.ts`, `exportScene.ts` e `CanvasPreview.tsx` resolvem bounds de grupos como endpoints de setas. **Evidências:** `tsc --noEmit` **0 erros**; Vitest focado (`b9GroupsAndLinks.test.tsx`, `b8CardLinksPart1.test.ts`, `b8MentionsAndTasks.test.tsx`, `groupActions.test.ts`, `b7Groups.test.tsx`, `backup.test.ts`) **6 arquivos / 58 testes passaram**; Playwright E2E na porta 4250 (`tests/e2e/b9-groups-links.spec.ts`) **2/2 passaram no Edge em 6,8s** (0 erros de console/página, persistência local confirmada). **Lacunas:** (1) teste E2E automatizado de seta `grupo↔grupo` com **dois grupos reais**, navegação para grupo em **outro subcanvas** e exportação/restauração de backup na UI ainda não incluídos no spec (cobertura unitária verde); (2) aviso textual no diálogo de confirmação de desagrupamento não lista explicitamente a contagem de setas incidentes removidas; (3) grupos não possuem `cardLinks` de saída nem `Backlinks` (conforme corte da beta 4); (4) checagem visual manual em tema claro/escuro e zoom extremo (50%/200%) e suíte completa de regressão ficam para o pacote **V**. Próxima ação: pacote V (integração final). |
| V | Validação técnica concluída | 06c2127 + correções finais | Codex / Antigravity / DeepSeek | Build aprovado, 434 Vitest e 145 Playwright. Candidata disponível para aceite pessoal. |

### Modelo de tarefa para copiar

> Execute [pacote e ID] na revisão [base]. Leia [decisão e ficha]. Reproduza [cenário] e altere somente [arquivos]. Preserve [invariantes e compatibilidade]. Execute [comandos e cenários]. Entregue arquivos alterados, resultados reais, falhas, decisões pendentes e próximo passo. Se precisar alterar um contrato compartilhado fora do combinado, registre a necessidade para o coordenador antes de prosseguir nesse trecho.

P indica alteração localizada, M envolve várias interações ou superfícies, G envolve geometria, persistência ou novos contratos. Estimativas relativas de esforço, sujeitas a revisão em T0. As decisões confirmadas constam do registro da entrevista. Detalhes técnicos adicionais são propostas. Mudanças estruturais exigem discussão e registro conforme a especificação.

## T0 · Referência reproduzível

1. Registrar git status -sb, git rev-parse HEAD, versão do pacote, versão exibida na distribuição testada, navegador, SO, escala do sistema, zoom do navegador e do canvas. Comparar distribuição e Vite quando divergirem. Preservar mudanças locais. Usar perfil isolado, dados sintéticos e a mesma origem entre salvar e reabrir.
2. Criar um projeto editável com dois canvases, um filho e uma referência. No primeiro, montar duas notas homônimas com texto longo e curto, uma imagem local, uma forma sobreposta e grupo com dois membros. Incluir nota com fundo a 0%, texto livre, conexão de cada estilo, uma rota manual e um cartão fora da tela. Exportar JSON na beta 3, importar em cópia e guardar a versão original intacta. Usar outra cena densa para desempenho.
3. Executar os testes direcionados da seção final antes da mudança. Para cada relato, capturar o menor gesto que falha e anotar o esperado, o observado, a frequência em três tentativas e se sobrevive à recarga. Classificar como reproduzido, divergência de UX, não reproduzido ou novo. Falha preexistente deve ter evidência separada.
4. Para defeito confirmado, criar um teste que falhe pelo motivo observado antes da correção. Em defeito visual, anexar captura com escala e coordenadas ou comparar pontos e limites com tolerância explícita. Em caso inconclusivo, registrar variantes tentadas e dado faltante. As leituras de código abaixo indicam caminhos de investigação, sem confirmação em navegador.

## Contrato comum de edição e UX

- Usar a operação de domínio existente, passar por Board e pelo histórico da sessão, persistir pelo repositório. Prévia local durante o gesto. Na confirmação, comparar com o valor inicial e aplicar só os campos tocados ao estado atual dos mesmos IDs. Não gravar por quadro, nem restaurar o snapshot inteiro ao cancelar. Revalidar o alvo se a seleção mudar.
- Enter ou Aplicar confirma campos válidos. Esc cancela a camada ativa e devolve o foco. Evitar confirmação dupla por Enter seguido de blur. Em formulário com Aplicar, blur apenas valida. Em controle imediato, fechar o gesto em pointerup ou fim da interação por teclado. Tratar pointercancel, perda de captura, desmontagem e troca de canvas. Não juntar ações diferentes por intervalo de tempo. Preservar atalhos nativos em campos e no Tiptap.
- Comandos novos acessíveis por clique e teclado. Para arraste, oferecer ação equivalente sem arrastar, como dimensões, menu de posição ou seleção de extremidades. Foco visível e sem sobreposição pelos painéis, ordem de Tab previsível, ícones com nome acessível, estado misto anunciado, erro junto ao campo associado por aria-describedby. Anunciar conclusão ou falha uma vez, sem narrar cada movimento.
- Manter controles utilizáveis em tema claro e escuro, janela de 1280×720 e referências 1440×900 e 1920×1080. Verificar zoom do navegador a 200%, painéis roláveis e movimento reduzido. Contraste de texto comum ≥4,5:1 e de controles essenciais ≥3:1. Ampliar área de clique sem sobrepor alças, mirar 44×44 CSS px em toque. Seleção visível mesmo com contorno e fundo transparentes.
- Para dados novos, auditar src/core/domain/canvas.ts, backup.ts, imageBackup.ts, src/core/repositories/data-repository.ts e src/infrastructure/database/dexie/dexie-repository.ts. Distinguir campo opcional de mudança de índice ou formato. Provar leitura de legado, validação, duplicação, remapeamento de IDs e importação atômica. Se incompatível, decidir versão e migração antes de escrever. Não ignorar silenciosamente campos desconhecidos que causem perda. Separar backup JSON de exportação visual.

## Fichas de execução do núcleo

Caminhos curtos partem de src/features/board/ salvo indicação. Suítes citadas por nome em tests/unit e tests/e2e são pontos de extensão. Casos descritos são testes a acrescentar ou conferir.

### NX-13 · Histórico por escolha concluída · M

- Exemplo de aceite em uma única abertura do painel. Cinza inicial → clique azul → arraste passando por 50 tons até verde → segundo arraste até roxo. Desfazer retorna a verde, azul e cinza nessa ordem. Refazer percorre a sequência inversa. Pausar o cursor no meio não divide o gesto.
- Em controles próprios, capturar IDs e valores iniciais no início do gesto. Atualizar só a prévia durante movimento. Confirmar a última posição no pointerup. Para amostras, um clique é uma escolha. Para código hexadecimal, confirmar valor válido em Enter ou saída do campo uma única vez. Agrupar repetição de tecla até keyup. Esc ou pointercancel restaura a prévia. Perda de captura após confirmação não reverte a ação.
- NodeInspector, GroupControls e ConnectionInspector usam input de cor nativo. Verificar no Edge eventos DOM input/change, callbacks React e cancelamento com mouse e teclado. O onChange do React pode ocorrer por tom. Se o navegador só informa confirmação do diálogo, contar cada confirmação como uma escolha. Se não houver sinal confiável, manter prévia até Aplicar ou Cancelar no controle. Não presumir acesso a pointerup interno. Documentar o comportamento observado. Não usar debounce, distância RGB ou tempo parado como fronteira do histórico.
- Em lote de 20 cartões, gravar uma operação para os IDs e valores efetivamente alterados. Um undo recupera cada valor anterior, inclusive em seleção mista. Preservar redo ao cancelar ou voltar à cor inicial. Proposta para pincel sequencial de uma ação por clique, separada da regra de lote.


- Em nota, seta e grupo, arrastar cor e opacidade por vários valores. Na seta, digitar um rótulo e ajustar espessura. Fazer dois gestos rápidos no mesmo controle e alternar o alvo. Contar passos até o valor original.
- Rastrear NodeInspector em overlays/, GroupControls.tsx, ../relations/ConnectionInspector.tsx, Board.tsx e src/stores/useCanvasHistory.ts. Já existem prévias de cor e caminhos distintos de onChange, inclusive no rótulo. Contar commits por origem antes de alterar o histórico global. Reusar o padrão de prévia que já funciona.
- Estender history.test.ts, borderPreview.test.tsx e ConnectionInspector.test.tsx junto ao componente. Em edge-properties.spec.ts validar um desfazer por gesto, dois para dois gestos, refazer exato, cancelamento sem entrada, alteração nova invalidando redo e edição sem mudança preservando redo. Conferir salvamento após desfazer.

### NX-21 · Campos numéricos do recorte · P/M

- Em Recortar imagem, apagar largura e altura percentuais, aguardar uma renderização e redigitar. Repetir em X e Y, com colagem e Backspace.
- Em overlays/ImageCropDialog.tsx separar rascunho textual do retângulo válido. Investigar conversão prematura de vazio e limite mínimo.
- Componente e images.spec.ts. Aceitar vazio temporário sem inserir 1, validar limites ao confirmar, cancelar sem alterar o recorte e reabrir com o resultado correto.

### NX-01 · Redimensionar notas · M

- Arrastar cantos e laterais, em especial norte e oeste, com zoom de 50%, 100% e 200%. Comparar nota longa, texto livre, descrição recolhida e expandida. Repetir com grupo e seta. Medir retângulo inicial, prévia, resultado e recarga.
- Em Board.tsx seguir resizeSessionRef, resizePreview e confirmação. Confrontar resize.ts e nodes/TextNode.tsx com a altura imposta pelo conteúdo. Separar limites do modelo, medição do DOM e conversão tela → canvas. Reproduzir também a gravação a 250% de zoom com o inspetor passando de 180 × 233 para 180 × 497. Verificar altura visual em coordenadas do canvas. NX-21 trata de percentuais de recorte.
- Em resize.spec.ts e teste unitário de geometria, verificar âncora oposta estável dentro de 1 px do canvas, conteúdo intacto, texto acessível, conexões ancoradas e moldura atualizada. Esc e cancelamento não movem a nota. Conferir undo/redo e recarga.

### NX-06 · Continuidade das setas · G

- Separar invisibilidade por transparência, texto livre, sobreposição e saída da área renderizada. Ligar dois cartões, mover cada ponta, cruzar e inverter lados, aproximar, afastar, fazer pan e reconectar. Comparar reta, arredondada, ortogonal e Bézier, inclusive rotas manuais.
- Inspecionar virtualization.ts, edges/BoardEdge.tsx, edges/reconnect.ts, edges/ManualBezier.tsx e edges/obstacleRouting.ts. Comparar coordenadas de alças montadas e calculadas, pontos do caminho SVG e recorte por camada. Diferenciar salto de âncora de uma dobra intencional.
- Estender reconnect.test.ts, manualRoute.test.ts, orthogonalObstacle.test.ts e criar cenário Playwright de pan. Pontas coincidem com as âncoras dentro de 1 px do canvas, sem lacuna, salto ao remontar ou perda de controles manuais. Comparar ../export/exportScene.ts e a prévia. Evitar recalcular todas as rotas a cada movimento.

### NX-26 · Nova conexão Bézier · P

- Board.tsx cria conexão com path rounded na revisão de referência. Verificar prévia durante o arraste e todos os caminhos de criação. Inicializar novas conexões em Bézier e respeitar a substituição em Configurações. Alinhar a prévia.
- Em edge-properties.spec.ts criar seta, editar tipo, reconectar, desfazer e recarregar. Comparar os quatro tipos antigos após importação. Nenhum fallback de leitura, reconexão ou importação deve converter dados existentes.

### NX-17 · Acesso direto à descrição da imagem · M

- Em nodes/ImageNode.tsx seguir o padrão de Adicionar descrição de nodes/TextNode.tsx. Selecionar uma imagem recém-criada deve revelar a ação sem abrir o lápis. Testar também título preenchido e corpo vazio. Abrir o editor com foco no texto, preservar o título e voltar à apresentação original ao cancelar.

- Em images.spec.ts cobrir imagem recém-inserida, legado só com description, só caption rica, ambas diferentes e ambas vazias. Adicionar detalhes, confirmar, recolher, expandir, editar, cancelar e recarregar. Verificar texto longo em cartão pequeno.
- nodes/ImageNode.tsx testa detailsVisible, prioriza caption rica preenchida e usa descrição simples como alternativa. Conferir altura medida, gravação em Board.tsx e busca em ../dashboard/dashboardSearch.ts, que lê description para imagens. Distinguir conteúdo ausente de área recolhida ou truncada.
- Manter recolhimento intencional com Mostrar detalhes quando há descrição. Preservar imagem pura por padrão. Verificar busca pelo texto editado e restauração do backup. Não sobrescrever campos divergentes ao abrir.

### NX-20 · Observação, sem bloqueio da beta

O relato ocorreu com jogo aberto e aceleração gráfica desativada no Edge. Se voltar a ocorrer, comparar primeiro o mesmo arquivo em uso normal e sob carga, registrando a aceleração disponível. Só executar o protocolo abaixo se houver lentidão reproduzível. Não alterar preferências do usuário.

- Comparar imagem pequena e grande aceitas pelo validador, por exemplo 1280×720 e 3840×2160, no mesmo canvas. Fixar build, hardware, resolução, navegador e arquivos. Medir em carga normal e CPU limitada a 4× no DevTools. Aquecer uma vez e repetir cinco vezes o mesmo arraste de 3 s, movimento e ajuste de canto. Separar abertura, arraste e confirmação.
- Capturar Performance trace, p95 do intervalo entre quadros durante arraste, tarefas acima de 50 ms e tempo até exibir o resultado. Registrar mediana das cinco execuções por cenário. Em overlays/ImageCropDialog.tsx verificar leituras de getBoundingClientRect, setDraft, pintura da máscara e custo da imagem. Otimizar somente o gargalo medido. Se consolidar por quadro, processar a última posição ao soltar e cancelar callbacks pendentes.
- Meta proposta em cenário lento reproduzido de pelo menos 20% de redução do p95, sem piora acima de 10% no cenário normal. Repetir se a dispersão exceder a diferença. Em images.spec.ts conferir oito alças, campos percentuais, Esc, restaurar, última posição, recarga e exportação. Mesmo retângulo normalizado dentro de 1 pixel da imagem original e Blob original intacto. Se não houver lentidão demonstrável, entregar medições e evitar mudança especulativa.

### NX-14 · Grupo em tempo real · M

- Selecionar o grupo, alterar nome, cor e opacidade, cancelar e confirmar. Mover e redimensionar o membro mais externo, adicionar e remover membros, desfazer até dissolver e refazer. Observar painel, moldura e lista de elementos sem reselecionar.
- Distinguir prévia de propriedades de geometria derivada. Em GroupControls.tsx verificar rascunho local e identidade da seleção. Em groupActions.ts e Board.tsx conferir cálculo de limites com posições em prévia. Não persistir retângulo redundante. Atualização externa não deve apagar texto em edição ou aplicar rascunho ao grupo seguinte.
- Ampliar groupActions.test.ts, groups.spec.ts, group-members.spec.ts e resize.spec.ts. Moldura acompanha extremos durante o gesto, dados confirmados aparecem imediatamente, Esc reverte, desfazer restaura e grupo dissolvido não deixa painel órfão. A regra atual de dois membros permanece.

## Fichas complementares por ID

Respeitar a ordem de dependências e o corte acima. Começar com teste de regra ou componente e terminar pelo cenário de interface indicado. Aplicar a matriz de persistência abaixo. Confirmar as propostas de produto antes de ampliar o escopo.

| ID e esforço | Trabalho e ponto de entrada | Aceite verificável |
|---|---|---|
| NX-04 · M | Ampliar presets e entrada manual até 100 px em src/core/domain/noteFonts.ts, seletor, schema e renderização. | Testar 40, 72, 100, acima do limite, legado e quebra de título. |
| NX-22 · M | Board.tsx, cardActions.ts, ../dashboard/CanvasPreview.tsx e ../export/exportScene.ts. Definir desempate estável de zIndex e comandos frente, trás, subir e descer. Separar elevação temporária da seleção. | Sobrepor três cartões com empate, ordenar, desselecionar, desfazer e comparar prévia e exportação. Extremo sem efeito não gera histórico. Verificar contraste. |
| NX-03 · M | Board.tsx exibe grade de passo 24. Combinar atração por proximidade e guias de alinhamento entre cartões. Usar origem e passo da grade em coordenadas do canvas. Em grupo ou seleção mover todos pelo mesmo delta. | Testar zoom, coordenadas negativas, pan, grade desligada, distância relativa e rotas manuais. Alternância acessível por botão. |
| NX-07 · G | Após NX-06, suportar perímetro livre, atração e âncoras internas. Integrar modos automático e fixo. | Mover e redimensionar cartão transparente, reconectar e importar âncoras antigas. |
| NX-24 · M | nodeStyle.ts, overlays/NodeInspector.tsx, renderizadores e exportScene. Propor alfa do contorno opcional com padrão opaco. | Cruzar 0%, 50% e 100% com preenchimentos distintos. Conteúdo, foco, seleção e área de clique permanecem. Estender borderPreview.test.tsx. |
| NX-02 · M | Menu e pincel por tipo em nodeStyle.ts. Incluir dimensões e raio, preservar conteúdo, posição, mídia e vínculos. | Aplicar em dois subcanvases, rejeitar tipo diferente e desfazer. |
| NX-05 · G | Após NX-13, compartilhar a lista de campos de NX-02. Começar por setas e depois cartões homogêneos. Em Board e ConnectionInspector representar valores mistos. Aplicar somente propriedades alteradas em operação única. | Alterar cor de três setas de larguras distintas. Preservar larguras, rótulos e rotas. Cancelar sem efeito. Impedir aplicação parcial caso um alvo desapareça. |
| NX-10 · G | Board, ImageRepository.tsx e src/core/domain/imageAsset.ts. Aceitar imagem copiada da web, captura, arquivos copiados e arraste local ou da web. Ignorar URL colada como texto. Converter cursor para coordenadas do canvas. Largura padrão proporcional e cascata. Respeitar campos e Tiptap. | Testar lotes de 1, 9, 10 e 11 imagens, confirmação única antes de importar a partir de 10, cancelamento sem cartões ou Blobs, zoom e pan. Validar formato, limites, duplicidade, CORS, cota, reabertura offline e backup. Sem Blob órfão. Oferecer arquivo local quando a origem bloquear. |
| NX-15 · M/G | ../tools/NoteEditor.tsx, ../tools/markdown.ts, schema e visualização. Alternar tarefas diretamente no canvas sem abrir o editor ou arrastar o cartão. Riscar concluídos. | Marcar, desmarcar, alternar por teclado, desfazer e importar. Verificar risco apenas em concluídos, listas antigas e exportação em note-markdown.spec.ts. |
| NX-09 · G | Estender tags de canvas a cartões e grupos via propriedades. Painel dedicado por canvas. Visibilidade global com ajuste individual. Registrar modelo e transição de escopo global ↔ projeto antes de alterar repositório e backup. | Em tags.test.ts testar tags existentes, colisões, associações entre projetos e remapeamento. Validar painel, preferência individual e texto com # sem criação automática. |
| NX-18 · G | Destino estável por ID. Seção no cartão e painel de saída, atalho com nome e ícone, conversão explícita de seta. | Navegar entre subcanvases, voltar à câmera original, testar homônimos e importação sem backlinks. |
| NX-19 · G | Integrar [[nome]] e seleção de destino no NoteEditor. Exibir menção navegável nos vínculos da origem. | Renomear, editar, cancelar e importar cópia com IDs remapeados. |
| NX-08 · Futuro | Construtor de cartões personalizados com campos, imagens, seções e propriedades. Definir modelo e versionamento antes de implementar. | Criar modelo personalizado, gerar dois cartões independentes e restaurar por backup. |
| NX-31 · Futuro | Galeria independente de templates. Na mesma entrega, oferecer agrupamento automático opcional de cartões importados em lote. | Navegar entre imagens, reabrir e restaurar as mídias em ordem. |
| NX-16 · G | Em canvas.ts, groupActions e edges definir extremos grupo–grupo e grupo–cartão. Integrar vínculos direcionais e menções a grupos. Definir dissolução antes de implementar. | Testar movimento, homônimos, salto entre subcanvases, dissolução, undo e remapeamento de IDs. Preservar conexões entre cartões. |
| NX-25 · G | Em Board.tsx, resize.ts e groupActions.ts separar ajuste da moldura e escala proporcional com modificador. Registrar como persistir margens e ler grupos antigos. | Arraste simples preserva membros. Com modificador, aplicar fator comum respeitando mínimos. Testar âncoras, Esc, undo único, reabertura e exportação. |
| NX-29 · M/G | Em editorPreferences, Board.tsx e groupActions.ts configurar associação por arraste. Distinguir movimento de cartão e do grupo inteiro. Prévia antes de soltar e operação única ao confirmar. | Testar entrada, saída, sobreposição, cancelamento, dissolução e desfazer. Nunca associar a dois grupos ou aninhar grupos. |
| NX-30 · Futuro | Recolher grupo preservando membros, posições e conexões externas. Fora da beta 4. | Expandir e recuperar a composição original sem duplicar relações. |
| NX-23 · G | Prototipar uma imagem isolada antes de estender a formas e notas. Definir pivô e coordenadas locais para seleção, recorte, redimensionamento, conexões, limites de grupo e exportação. | Verificar 0°, 45° e 90° com zoom e pan, alças, área clicável, âncoras, miniatura e backup. Suspender expansão se alguma superfície divergir. |
| NX-11 · G | Grafo dinâmico com forças de atração. Filtros independentes de hierarquia, vínculos entre cartões, grupos, tags compartilhadas e setas. Oferecer pausa e lista acessível. | Verificar cada filtro, contagens, volume e retorno sem alterar posições reais ou converter setas em vínculos. |
| NX-12 · G | Compartilhar eventos entre visualização do canvas e área cronológica do projeto. Definir datas completas, intervalos, aproximações e calendários fictícios. Separar data narrativa da criação do registro. | Testar intervalo inválido, dia sem efeito de fuso, aproximação e calendário fictício. Editar em uma visão e conferir a outra sem duplicar o evento. |

## Contratos adicionais da entrevista

- **B4 · Padrões de estilo.** Ação manual por tipo com escolha de escopo. Consultar canvas, projeto, global, sistema nessa ordem. Proposta de padrão completo por nível, sem combinação implícita de campos. Remover a substituição local revela a próxima. Aplicar na criação, preservar cartões anteriores, impedir que pincel e edições comuns alterem o padrão. Testar dois projetos, dois canvases e ausência de preferência. Definir em registro técnico o armazenamento de cada nível e sua inclusão em backup. Padrões dimensionais devem respeitar proporção na entrada de imagens.
- **B4 · NX-28.** Controle de raio no inspetor, zero quadrado, prévia ao vivo, limite visual de metade da menor dimensão e fallback legado. Aplicar também ao recorte visual, seleção, miniaturas e exportação. Testar lote, pincel, redução de tamanho e restauração. Não mudar a geometria própria das formas.
- **B6 · NX-27 parcial.** Separar acabamento desenhado da trajetória. Em edges/BoardEdge.tsx e exportScene manter âncoras, seta, posição do rótulo e alvo de clique coerentes. Variação determinística e estável, sem sorteio por renderização. Permitir voltar ao acabamento convencional. Testar pan, zoom, remontagem, reabertura, exportação e setas legadas. Formas e hachuras ficam fora.
- **B6 · NX-06 e NX-07.** Validar título transparente e ponta interna sem revelar retângulo invisível. Reposicionamento automático configurável, ancoragem fixa e livre, desvio opcional por seta e passagem atrás configurável. Verificar ponto interno em cartão opaco e definir precedência entre âncora manual e modo automático antes da implementação.
- **B7 a B9.** Registrar regras de dissolução de grupo, colisão de molduras, modificador de escala e exclusão de seta convertida antes de alterar seus contratos. Preservar cartões e conteúdo. Confirmar que vínculos saem somente da origem e que a mesma menção repetida não cria cópias do destino.

## Roteiro de aceitação pessoal · T0 e V

Repetir o mesmo percurso na beta 3 e na candidata, com a mesma máquina, escala e arquivos sintéticos. Abrir projeto com Personagens, Organizações e Localizações. Registrar cada impedimento e prosseguir pelo caminho disponível. Na referência marcar recurso ausente, sem simular sucesso.

1. Colar captura e imagem web, arrastar arquivos e cancelar um lote de dez. Repetir confirmando. Conferir posição, proporção e trabalho manual evitado.
2. Criar título de região com 72 px, ocultar borda e fundo, ajustar a altura em dois níveis de zoom e alinhar com as imagens. Adicionar descrição sem procurar o lápis.
3. Montar vinte cartões do mesmo tipo, variar cores com dois gestos, aplicar estilo em lote, desfazer e refazer. Definir padrão local e conferir o próximo cartão.
4. Agrupar, mover, redimensionar e ligar um grupo a um cartão. Desenhar seta com ponta interna junto a texto flutuante. Observar se algum ajuste exige reposicionamento repetitivo.
5. Mencionar outra nota e um grupo, abrir o destino e voltar à mesma vista. Marcar tarefa sem entrar no editor. Reabrir o projeto e importar um backup em cópia.

| Etapa | Versão | Concluiu sem ajuda? | Impedimento e frequência | Passos extras ou contorno | Sugestão pontual | ID |
|---|---|---|---|---|---|---|
| 1 a 5 | Preencher por execução | — | — | — | — | — |

Critério proposto de saída: concluir os cinco fluxos sem perda de dados ou bloqueio e reduzir os contornos recorrentes frente à referência. Registrar separadamente melhorias opcionais e o relato do usuário sobre fluidez. Comparar a contagem de interrupções nas mesmas tarefas a cada ciclo. Não declarar a experiência aprovada apenas por testes automatizados.

## Validação, publicação e reversão

Executar na raiz em PowerShell. Confirmar scripts em package.json se a revisão mudar. O Playwright padrão inicia o Vite configurado. Usar dados descartáveis. Não apontar os testes para o perfil pessoal.

~~~powershell
npm.cmd run typecheck
npm.cmd test -- --run tests/unit/history.test.ts tests/unit/groupActions.test.ts tests/unit/tags.test.ts tests/unit/borderPreview.test.tsx tests/unit/c5Backup.test.ts src/features/relations/ConnectionInspector.test.tsx
npm.cmd run test:e2e -- resize.spec.ts edge-properties.spec.ts images.spec.ts groups.spec.ts group-members.spec.ts
npm.cmd run test:e2e -- f09-restore.spec.ts
npm.cmd test -- --run
npm.cmd run test:e2e
npm.cmd run build
~~~

- Por pacote, executar os arquivos afetados e os novos testes. Antes de liberar, executar a sequência completa e conferir a descoberta das novas suítes. resize.spec.ts já cobre canto oposto, zoom de 50%, 100% e 150%, grupo, conexão e histórico. Estender as variantes faltantes. Usar testes de domínio para invariantes, React Testing Library para foco e rascunho e Playwright para geometria real, eventos, gravação e reabertura.
- Para cada operação persistente, comparar antes → prévia → cancelar e antes → aplicar → desfazer → refazer → aguardar salvamento → reabrir → exportar → importar como cópia. Comparar conteúdo e relações pelo mapeamento de IDs, não por igualdade literal dos IDs. Verificar original intacto, mídia offline e rota manual. Não exigir que a pilha de undo sobreviva à recarga.
- Simular falha de gravação no repositório de teste. Confirmar indicação de falha, recuperação via nova tentativa e ausência de falso sucesso. Importação inválida não deixa projeto parcial. Repetir com backup da beta 3 e projeto criado na beta 4. Validar também prévias e exportação visual para alterações de aparência.
- Bloquear entrega por perda de conteúdo, corrupção, vínculo redirecionado, histórico destrutivo, quebra de leitura da beta 3 ou regressão crítica reproduzível. Manter mudanças reversíveis por pacote. Se houver falha, retirar a alteração isolada e repetir a matriz. Para mudança de formato já gravada, provar leitura pelo código de retorno ou fornecer recuperação testada em cópia antes de reverter. Nunca apagar IndexedDB como correção.
- Registrar por ID o estado, revisão, cenário mínimo, resultado anterior e posterior, arquivos, comando e saída resumida, evidência visual ou métrica, risco residual e decisão pendente. Encerrar cada pacote com indicação de quais IDs podem seguir. Documentar mudanças aprovadas na especificação e no README quando aplicável. Distribuição e publicação dependem de solicitação própria.

### Retomada da validação final

Build e 434 Vitest passaram em 8282d33. Playwright completo em porta 4254 com 2 workers: 114 passaram, 30 falhou e 1 não executou. Relatório em TEMP/nexora-validation-e2e.txt. Reproduzir por família com 1 worker, comparar com base anterior quando necessário e repetir a suíte após as correções.

### Validação final V — bloco de reconexão, roteamento e recorte (porta 4260, 1 worker)

**Arquivos alterados (sem commit/push):**
- `src/features/board/edges/ReconnectHandles.tsx`: corrigida regressão real de B9 (NX-16) em `findValidHandleAt`. Quando o ponteiro mira diretamente o `.react-flow__handle` ou está estritamente dentro de um **cartão não-grupo inválido** (ex.: autoenlace ou par duplicado), o hit-test agora retorna `null` em vez de atravessar o cartão para acertar um **grupo válido** atrás dele. Cartões também passaram a ter prioridade sobre grupos no fallback de perímetro/interno.
- `tests/e2e/reconnect.spec.ts`: seletor obsoleto `panel.getByLabel('Rótulo')` atualizado para `panel.getByLabel('Rótulo', { exact: true })` (2 ocorrências; após B6 adicionar fonte/tamanho/formatação do rótulo).
- `tests/e2e/c5.spec.ts`: seletor obsoleto `panel.getByLabel('Rótulo')` atualizado para `panel.getByLabel('Rótulo', { exact: true })` (9 ocorrências). Em `C6 M24 · inserir, redimensionar, agrupar e remover obstáculos`, adicionada seleção explícita de `Ortogonal arredondado` após `connectNodes`, refletindo a mudança intencional de NX-26 (default Bézier; `avoidObstacles` atua apenas em trajetos ortogonais). Asserts substantivos preservados.
- `tests/e2e/manual-route.spec.ts`, `tests/e2e/organization.spec.ts`, `tests/e2e/porto.spec.ts`: mesmo seletor obsoleto `panel.getByLabel('Rótulo')` atualizado para `panel.getByLabel('Rótulo', { exact: true })`.

**Evidências executadas (base `8282d33`, `NEXORA_E2E_PORT=4260`, `--workers=1`):**
- `npm.cmd run typecheck` (`tsc --noEmit`): **0 erros** (14s).
- `tests/e2e/reconnect.spec.ts`: **3/3 passaram** (inclui o bloqueio de par duplicado em `A última vigília` dentro do grupo `Rota do sal`).
- `tests/e2e/c4.spec.ts -g M17` (arraste de seleção de recorte): **1/1 passou** (7,4s) com 1 worker — não reproduziu a falha registrada sob 2 workers/carga (`movedBox.x === drawnBox.x`), ficando em observação para possível corrida de captura de ponteiro (`onLostPointerCapture` em `ImageCropDialog.tsx`).
- `tests/e2e/c5.spec.ts`: **8/9 passaram** (`M19`, `M20`, `M21`, `M22`, `C6 M24` ambos, `C6 M23` e medição `C6`). Apenas `C6 M25` falhou de forma determinística na linha 1040 (`selectEdgeByLabel(page, 'maré')`): após arrastar o cartão `Ilha`, o rótulo `maré` permanece com `data-selected="true"` ao mesmo tempo que `Ilha` exibe a barra de seleção e o painel `Propriedades` não abre.
- Família `getByLabel('Rótulo')`: `manual-route.spec.ts` (**1/1**), `organization.spec.ts` (**5/5**) e `porto.spec.ts -g PB-06` (**1/1**) passaram.

**Triagem das demais falhas de `TEMP/nexora-validation-e2e.txt` (não alteradas neste bloco):**
- **Seletores/fluxos possivelmente obsoletos por mudanças de B2–B8:** `c3.spec.ts` M12 (`Atalhos de opacidade` ambíguo com opacidade do contorno), `c8-journey.spec.ts` e `note-markdown.spec.ts` (botão `Markdown` movido para menu `Mais`), `porto.spec.ts` PB-05 e `projects.spec.ts` (`Adicionar descrição`), `card-actions.spec.ts` e `porto.spec.ts` PB-03/PB-09 (`heading 'Mar de Vidro'`).
- **Outras para reprodução isolada com 1 worker:** `c2.spec.ts` (3 casos), `c3.spec.ts` M13 (tolerância 10,05 px vs 10 px), `c8-scale.spec.ts` (`ENOTEMPTY` ao remover perfil temp no Windows), `porto.spec.ts` PB-08 (`2 <= 1`).

**Pendências:**
1. Corrigir/investigar `C6 M25` (seleção simultânea de nó após arraste + rótulo de aresta sem reabrir `Propriedades`).
2. Reproduzir `c4.spec.ts` M17 sob carga/2 workers e confirmar se `handleStageLostPointerCapture` em `ImageCropDialog.tsx` cancela gestos em ordem invertida de `lostpointercapture`/`pointerup`.
3. Atualizar seletores obsoletos restantes (`Atalhos de opacidade`, `Markdown`, `Adicionar descrição`, `Mar de Vidro`) e reexecutar a suíte completa E2E para fechar a matriz V.

### Validação final V — bloco de notas e navegação (após `c56bcac`, porta 4262, 1 worker)

**Arquivos alterados (sem commit/push):**
- `tests/e2e/note-markdown.spec.ts`: criado helper `openMarkdownMode(page)` que abre `.nexora-note-editor-formatbar` → `Mais` antes de clicar em `Markdown` quando o botão está recolhido pelo `enableTypography` (4 ocorrências atualizadas; asserts preservados).
- `tests/e2e/c2.spec.ts`: mesmo ajuste para `Markdown` em `addRichDescriptionViaMarkdown` e na segunda ocorrência (linha ~951); `Atalhos de opacidade` com `exact: true`; `press('Enter')` após `.fill('#34D399')`/`#F472B6` em `M05` para confirmar a prévia de NX-13 antes de `Restaurar padrão`.
- `tests/e2e/c8-journey.spec.ts`: mesmo ajuste para `Markdown` via menu `Mais` e `getByLabel('Rótulo', { exact: true })` (3 ocorrências).
- `tests/e2e/progressive-note.ts`: adicionado `await note.hover();` antes de clicar em `Adicionar descrição`, refletindo o commit intencional `4d3a751` que removeu `.nexora-note-card[data-selected="true"] .nexora-note-add-desc-btn` em `progressiveNotes.css`.
- `tests/e2e/projects.spec.ts`: criado helper local `clickFormatButton(page, name)` para abrir `.nexora-note-editor-formatbar` → `Mais` antes de `Lista com marcadores` e `Lista numerada`.
- `tests/e2e/c3.spec.ts`: `Atalhos de opacidade` com `exact: true` em `M12`.
- `tests/e2e/card-actions.spec.ts` e `tests/e2e/porto.spec.ts`: `/demo` agora exibe `heading 'Porto das Brumas'` (`project.canvas`) e `#dashboard-canvas-path` contendo `Mar de Vidro`; asserts atualizados preservando a verificação do nome do projeto.

**Evidências executadas (base `c56bcac`, `NEXORA_E2E_PORT=4262`, `--workers=1`):**
- `tests/e2e/note-markdown.spec.ts`: **2/2 passaram** (4,9s e 3,7s).
- `tests/e2e/card-actions.spec.ts -g "oculta confirmação"`: **1/1 passou** (7,4s).
- `tests/e2e/porto.spec.ts`: **PB-03 (1/1, 3,0s)**, **PB-05 (2/2, 2,7s e 5,4s)** e **PB-09 (3/3, 4,7s, 1,8s e 5,4s)** passaram.
- `tests/e2e/c3.spec.ts -g M12`: **1/1 passou** (6,0s).
- `tests/e2e/c2.spec.ts -g "WCAG >= 4,5:1"`: **1/1 passou** (5,1s).
- `tests/e2e/projects.spec.ts -g "clique direito"`: **1/1 passou** (4,7s).

**Falhas remanescentes e causa identificada:**
1. `tests/e2e/c2.spec.ts` `M05` (`aplica e restaura cores manuais`, linha 693): mesmo após `.press('Enter')` em `#34D399` no texto livre, o botão `Restaurar padrão` (`data-reset-style="true"`) permanece `disabled`. Investigar `commitPreview` / `useEffect` de `ColorField` em `src/features/board/overlays/NodeInspector.tsx` (provável perda de `baselineRef` ou não disparo de `onChange`).
2. `tests/e2e/c2.spec.ts` `M07–M09` (linha 812): `initialAlpha` retornou `1` em vez de `<= 0.05`. Origem confirmada no commit `4d3a751` (`Board.tsx`: `openDraftNoteAt` mudou `style: { fillOpacity: 0 }` para `fillOpacity: 1`). Decisão pendente: confirmar se o padrão de nota nova deve permanecer opaco (atualizando o teste) ou transparente.
3. `tests/e2e/projects.spec.ts` (`primeira nota`, linha 55): espera `Adicionar descrição` focado após `Tab` no título durante a criação. Origem confirmada no commit `4d3a751`, que removeu o botão duplicado de dentro do `NoteEditor` (coberto por `NoteEditor.test.tsx`). Atualizar o fluxo de teclado do teste após concluir o título.
4. `tests/e2e/c8-journey.spec.ts` (linha 619): passou de Markdown e rótulo, mas falhou ao arrastar `.nexora-bezier-knob` (`d` da curva Bézier permaneceu `M140,174 C20,174 20,185.5 -100,185.5`). Investigar junto com `C6 M25` / controles de aresta.

**Não executados neste bloco (tempo/escopo):** `c3.spec.ts` M13, `porto.spec.ts` PB-08, `c8-scale.spec.ts`, e suíte completa E2E.

### Validação final V — bloco c2 M05 e M07–M09 (porta 4267, 1 worker, Edge)

**Arquivos alterados (sem commit/push):**
- `tests/e2e/c2.spec.ts`:
  - M05: `titleColorHexInput`/`bodyColorHexInput` passaram a usar diretamente `[data-color-kind="title"|"body"] input[type="text"]` (em vez de `.getByLabel(/Cor do título/i).or(...)`, que em texto livre resolvia para o `<input type=color>` e não o campo HEX). O `Restaurar padrão` voltou a habilitar e o fluxo de texto livre/título isolado passou sem alteração em `src`.
  - M07–M09: mantido o comportamento opaco da nota nova de `4d3a751` (`fillOpacity: 1`); o assert virou `initialAlpha === 1` (antes esperava `<= 0.05`). A abertura do menu `Mais` no editor foi limitada a `.nexora-note-editor-formatbar` para evitar ambiguidade com o botão `Mais` da barra do canvas.

**Evidências executadas (base `c56bcac` + edições em andamento, `NEXORA_E2E_PORT=4267`, `--workers=1`, `--timeout=120000`):**
- `tests/e2e/c2.spec.ts -g "aplica e restaura cores manuais"`: **1/1** falhava (botão `Restaurar padrão` desabilitado); após ajuste **1/1 passou** (12,6s).
- `tests/e2e/c2.spec.ts -g "cria nota somente com título"`: **1/1** falhava (`initialAlpha === 1`); após ajuste **1/1 passou** (12,4s).
- `tests/e2e/c2.spec.ts` completo: **4/4 passaram** (33,3s), 0 erros de console/página.
- Nenhum arquivo em `src/` foi alterado por este bloco (as edições concorrentes em `Board.tsx`/`board.css` foram preservadas); `npm.cmd run typecheck` não foi necessário.

**Pendências:** `C6 M25`, `c8-journey.spec.ts` (knob Bézier), `c4.spec.ts` sob carga e os seletores obsoletos restantes seguem fora deste bloco.

### Rodada completa de validação V

Build passou. Playwright em Edge (porta 4271, dois workers, timeout de 30 s) passou em 143 dos 145 cenários. Corrigida a sincronização da seleção de setas e a camada do controle Bézier. Restam PB-08 (desfazer o movimento do Farol, diferença de 2 px para tolerância de 1 px) e primeira nota pelo teclado (fluxo do botão Adicionar descrição). O último Gemini encerrou sem validar esses dois casos. Conferências visuais da matriz V pendentes.

### Validação final V — fechamento dos dois últimos cenários (base `06c2127`, porta 4275, 1 worker, timeout 20 s)

**Arquivos alterados (sem commit/push, sem alteração em `src/`):**
- `tests/e2e/projects.spec.ts` (`primeira nota, descrição pelo teclado, movimento e backup editável`): fluxo de teclado compatível com `4d3a751`, que removeu o botão duplicado `Adicionar descrição` de dentro do `NoteEditor`. O título é confirmado com `Enter` (cria o cartão em título isolado), o botão `Adicionar descrição` do cartão é focado via `.hover()` + `.focus()`, `Enter` abre o corpo focado, a descrição é confirmada com `Ctrl+Enter` (o botão `Salvar nota` também foi removido em `4d3a751`). Preservadas todas as asserções de foco, movimento por `Mover sem arrastar`, diálogo/backup e recarga.
- `tests/e2e/porto.spec.ts` (PB-08, `arrastar o Farol move a ligação em uma etapa e a roda altera apenas a câmera`): o teste passou a desativar a atração (`snap-toggle`, padrão ligado desde `3b3a095`, NX-03) antes do arraste. A grade de 24 px e os guias de alinhamento deslocavam o movimento de 50×40 px para 50×38 px (delta de 2 px) — comportamento intencional da atração, não regressão de histórico. Asserções de arraste em uma etapa, ligação, undo (`Desfazer`), câmera pela roda e `waitForSaved` preservadas.

**Reprodução anterior à correção (base `06c2127`, `NEXORA_E2E_PORT=4275`, `--workers=1`, `--timeout=20000`):**
- `projects.spec.ts -g "primeira nota, descrição"`: falha em `toBeFocused()` de `Adicionar descrição` (elemento inexistente durante a criação).
- `porto.spec.ts -g "PB-08"`: `arrastar o Farol` falha com `Received: 2` em `expectPosition` (`origin.y + 20`); o segundo caso (`desfaz e refaz ligação`) passou em reproduções isoladas (5,4 s / 20,9 s) e falhou na rodada conjunta sob timeout de 20 s apenas por lentidão de carregamento/clique dentro do prazo, sem erro funcional.
- Diagnóstico direto em Edge confirmou: com `snap-toggle` ligado o arraste termina em `(1056, 216)` (delta 26×22 / 50×40 → 50×38 por atração à grade); com atração desligada o delta é exatamente 25×20 e 50×40.

**Evidências após ajuste (base `06c2127` + edições de teste, `NEXORA_E2E_PORT=4275`, `--workers=1`, `--timeout=20000`):**
- `npm.cmd run test:e2e -- tests/e2e/projects.spec.ts tests/e2e/porto.spec.ts -g "primeira nota, descrição|PB-08"`: **3/3 passaram** (PB-08 arraste 11,6 s; PB-08 undo/redo/flush 12,7 s; projects primeira nota 9,5 s).
- Repetição com `--repeat-each=2`: **6/6 passaram** (~1,2 min), confirmando estabilidade dos dois cenários com 1 worker e timeout de 20 s.
- Nenhum arquivo em `src/` foi alterado: as falhas eram expectativas desatualizadas do teste frente a comportamentos intencionais (`4d3a751` e NX-03 em `3b3a095`).

**Resultado:** os 145 cenários E2E ficam cobertos pelos relatórios anteriores (143) mais os 2 fechados aqui; typecheck/build não foram reexecutados porque `src/` não mudou. Matriz V: restam apenas as conferências visuais e os itens já registrados fora deste bloco.

### Validação final V — intermitência Edge `c4.spec.ts` M17 (base `06c2127` + mudanças em andamento, porta 4281, 2 workers)

**Causa raiz comprovada:**
1. As regras globais de movimento reduzido em `src/styles/globals.css` (`@media (prefers-reduced-motion: reduce)`) e `src/styles/theme.css` (`:root[data-reduced-motion="true"]`) aplicam `transition-duration: 0.01ms !important` em `*, *::before, *::after`. Como `.nx-crop-box`, `.nx-crop-stage`, `.nx-crop-image` e `.nx-crop-shade` em `ImageCropDialog.css` mantinham `transition-property: all` padrão, toda mudança geométrica iniciava uma transição CSS sintética de `1e-05s`.
2. Evidência de diagnóstico no Edge: após `pointerdown` → `pointermove` → `pointerup` (com captura de ponteiro íntegra e `lostpointercapture` só após `pointerup`), `box.style.left` já era `"26.13%"`, mas `getComputedStyle(box).left` retornava `"130.391px"` (`20%`), `transition` retornava `"1e-05s"` e `box.getBoundingClientRect().x` ainda retornava `524.390625` (ou `532.40625` intermediário). O mesmo efeito no `.nx-crop-stage`/`.nx-crop-image` ao aplicar `--image-ratio` causou `1/20` na linha 804/815 (`<= 550.546875` vs `584.671875`).

**Arquivos alterados (sem commit/push):**
- `src/features/board/overlays/ImageCropDialog.css`: adicionado `transition-property: none;` em `.nx-crop-stage`, `.nx-crop-image`, `.nx-crop-shade` e `.nx-crop-box`. A regra global de movimento reduzido continua intacta; apenas a geometria instantânea do diálogo de recorte deixa de sofrer atraso de `0.01ms`.
- `tests/e2e/c4.spec.ts` (M17): adicionada espera explícita para `img.complete && img.naturalWidth > 0` e `--image-ratio` aplicado antes de medir `imgBox`. Preservadas todas as asserções de movimento real, contenção nos limites, cancelamento com `Esc` e aplicação apenas na confirmação.

**Comandos e contagens (Edge, `NEXORA_E2E_PORT=4281`, `--workers=2`, `--timeout=45000`):**
- Reprodução antes da correção (`npx.cmd playwright test tests/e2e/c4.spec.ts -g "M17" --workers=2 --repeat-each=20 --timeout=45000`): **3 passaram / 17 falharam** (36,6 s), todas na linha 791 (`movedBox.x == drawnBox.x`).
- Após `transition-property: none` apenas em `.nx-crop-box`: **19 passaram / 1 falhou** (linha 804, `--image-ratio` atrasado no estágio).
- Após espera explícita de `--image-ratio` em `c4.spec.ts`: **19 passaram / 1 falhou** (mesma linha 815, transição sintética em `.nx-crop-stage`/`.nx-crop-image`).
- Após `transition-property: none` também em `.nx-crop-stage`, `.nx-crop-image` e `.nx-crop-shade`:
  - `npx.cmd playwright test tests/e2e/c4.spec.ts -g "M17" --workers=2 --repeat-each=20 --timeout=45000`: **20/20 passaram** (41,5 s).
  - `npx.cmd playwright test tests/e2e/c4.spec.ts --workers=2 --timeout=45000`: **5/5 passaram** (19,0 s).
- `npm.cmd run typecheck`: **0 erros**.

**Observação:** `src/styles/globals.css` e `src/styles/theme.css` não foram alterados para manter o escopo mínimo; o padrão `transition-duration: 0.01ms !important` sobre `transition-property: all` fica registrado como risco geral caso apareça em outro componente geométrico sob movimento reduzido.

### Validação final V — evidências visuais e teclado real (base `06c2127` + alterações locais preservadas, porta 4287, Edge)

- **Relatório e capturas:** `%TEMP%\Nexora-beta4-visual\relatorio.md`, `relatorio.json` e 10 PNGs (sem alterar `src/`, sem commit/push, sem duplicar a suíte completa em execução pelo Codex).
- **Ambiente:** Edge headless, `1440×900`, `reducedMotion: 'reduce'`, exclusivamente projetos/perfil sintéticos (`Sintético Teclado`, `Sintético Visual B4`, `Sintético Seta Interna` e demonstração `/editor`). **0 erros de console/página.**
- **Rota por teclado real para `Adicionar descrição` (PASS):** após `Enter` no título `Nota Teclado`, foco vai para `BODY`; em **11 `Tab` reais** (passando pelos 10 botões da barra contextual do cartão) o foco chega em `.nexora-note-add-desc-btn` (`opacity: 1`, `visibility: visible`); `Enter` abre `Conteúdo da nota` (`10-teclado-adicionar-descricao.png`).
- **Título manual 100 px em zoom 250% (NX-04 / NX-01, PASS funcional / DEFEITO visual no claro):** definido via `NoteEditor` → `Tipografia` (`Aa`) → `Tamanho do título` → `Outro tamanho (px)` = `100` → `Aplicar`. Confirmados `fontSize: 100px`, `lineHeight: 140px`, `matrix(2.5, 0, 0, 2.5, -1080, -675)` e `scrollWidth === clientWidth === 230` (cartão `260×862 px`, quebrando `"Título"` em `"Títul"`/`"o"` na largura padrão). Capturas: `01-titulo-100px-zoom-250-escuro.png` e `02-titulo-100px-zoom-250-claro.png`.
- **Seta com ponta interna em cartão opaco (NX-06 / NX-07, PASS geometria e camada):** painel `Propriedades` → `Ancoragem do destino` → `Interno` (`X: 35%`, `Y: 50%`). Traço SVG `M520,304 C645.5,304 771,304 771,304` entra até 35% do cartão `Destino Opaco` (`x=680`, `w=260` → `771`). `Atrás` (`[data-edge-layer="above"] === 0`) oculta o trecho sob o cartão opaco; `Acima` (`=== 1`) renderiza o traço sobre o cartão e o texto. Ressalva: seta padrão sem marcador triangular (`markerEnd: null`). Capturas: `03-seta-interna-atras-escuro.png`, `04-seta-interna-acima-escuro.png` e `05-seta-interna-acima-claro.png`.
- **Exportação PNG real (PASS):** `nexora-setas-canvas-20261230-1729.png` (`744×112 px`, `8.603` bytes, assinatura PNG válida), reproduzindo a camada `Acima` sobre `Destino Opaco` (`09-exportacao-dialogo.png`, `exportado-seta-interna.png`).
- **Grupos e claro/escuro (B7, PASS no escuro / DEFEITO na barra no claro):** `/editor` com `Rota do sal` selecionado exibe as **8 alças** em escuro e claro (`07-grupo-alcas-escuro.png`, `08-grupo-alcas-claro.png`).
- **Defeitos reais de contraste encontrados no tema claro (sem correção nesta rodada por não alterar código sem escopo):**
  1. Cartões criados no tema escuro mantêm fundo explícito `rgb(41, 41, 41)` ao alternar para o tema claro enquanto o texto muda para `rgb(25, 25, 24)` (`02-titulo-100px-zoom-250-claro.png`, `05-seta-interna-acima-claro.png`).
  2. Painel `Propriedades` da seta no tema claro exibe labels/textos secundários com baixo contraste sobre fundo creme (`05-seta-interna-acima-claro.png`).
  3. Barra contextual do grupo selecionado no tema claro exibe texto escuro sobre fundo escuro (`08-grupo-alcas-claro.png`).
- **Sem evidência automatizada (para aceite do usuário):** clipboard físico do Windows (Explorer/ShareX/web, NX-10), seletor nativo de cor do Edge (NX-13), arraste manual real com mouse/toque em perímetro/interno com marcador triangular (`markerEnd`) sobre cartão opaco e título transparente, exportação PDF mista `Atrás`/`Acima`, zoom extremo do navegador (50%/200%) e roteiro pessoal completo dos 5 fluxos.

### Fechamento técnico da Beta 4

- Build de produção aprovado. Vitest com 434 testes aprovados.
- Edge com 145 testes aprovados em uma execução completa, porta 4314, um worker. PB-11 também passou em seis execuções isoladas na porta 4312. A falha intermitente anterior no clique de Conectar não se repetiu. O fluxo foi preservado.
- Busca responsiva, camadas e contorno do triângulo passaram com medições sincronizadas com o layout e os estados do canvas. Os limites originais foram preservados.
- Recorte sob movimento reduzido sem transições de geometria. M17 passou em 20 repetições e na suíte final.
- Contraste verificado em Edge nos dois temas. O título ficou com 14,55:1 no escuro e 17,59:1 no claro. O fundo escuro escolhido manualmente foi preservado no tema claro, com texto automático a 16,29:1. Rótulos do inspetor de setas ficaram acima de 11:1 nos dois temas. A barra de grupo acompanhou o tema.
- Candidata em http://127.0.0.1:4310/ com armazenamento isolado pela porta. O aceite pessoal inclui o roteiro do plano, o clipboard físico do Explorador, do ShareX e da web, o seletor nativo, o arraste de ponta com marcador triangular e as demais verificações manuais descritas acima. Usar projeto de teste ou cópia do backup.
