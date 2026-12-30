# Nexora · Decisões de produto da beta 4

Entrevista concluída nos oito blocos, perguntas 1 a 62. Este registro descreve o comportamento desejado. O [plano operacional](PLANO-BETA-4.md) define o corte da versão e as validações. Decisões posteriores prevalecem sobre hipóteses anteriores. A implementação ainda não começou nesta etapa.

## Histórico, desempenho e escopo · Perguntas 54 a 62

- **54 · NX-13.** Desfazer volta à escolha anterior, mesmo dentro do mesmo painel. Para diferenciar tons explorados de escolhas, adotar como regra operacional proposta uma ação por clique em amostra, arraste concluído ou valor confirmado. Um seletor nativo pode expor apenas o resultado confirmado da janela. Não inferir escolhas por diferença de cor ou tempo de pausa.
- **55.** Uma ação coletiva restaura de uma vez todos os valores individuais. Para pincel aplicado por cliques separados, propor uma ação por destino. A resposta A confirmou apenas o lote.
- **56.** Histórico durante a sessão na beta 4. Recuperar a pilha após reabertura fica para o futuro. O conteúdo confirmado continua salvo.
- **57.** Estilo padrão manual por tipo com precedência canvas → projeto → global → padrão do sistema. Não incluir a biblioteca de templates.
- **58.** Sem outros problemas relevantes de desempenho relatados. Manter NX-20 em observação.
- **59–60.** Estratégia B com a exceção explícita de NX-27, somente setas desenhadas na beta 4. Reservar o estilo completo para outra versão.
- **61.** Codex planeja, coordena, revisa e integra. Gemini Helio e DeepSeek executam tarefas delimitadas e intercambiáveis conforme disponibilidade. Registrar o estado no repositório a cada troca.
- **62.** Sucesso significa concluir o fluxo real de construção do mapa com menos interrupções a cada ciclo. Rastrear impedimentos, contornos manuais e sugestões pontuais separadamente no mesmo roteiro.

## Tags e visualizações · Perguntas 43 a 53

**53 · Ordem estratégica.** 1º tags avançadas (NX-09), 2º linha do tempo (NX-12), 3º grafo global (NX-11). As três frentes ficam após a beta 4.

- **43–47 · NX-09.** Tags em canvases, subcanvases, cartões de qualquer tipo e grupos. Conexões ficam de fora. Escolher escopo global ou por projeto e permitir alterá-lo em tags existentes. Visibilidade global com ajuste individual por elemento. Gerenciar pelas propriedades. Texto com # permanece texto comum. Consultar em painel dedicado com resultados agrupados por canvas.
- **Mudanças de escopo.** Definir como preservar associações em outros projetos ao restringir uma tag global, resolver nomes repetidos e transportar tags em backups. Escopo da tag e visibilidade do rótulo são preferências distintas.
- **48–49 · NX-11.** Grafo global dinâmico com física de atração e filtros independentes para hierarquia de canvases, cartões vinculados, grupos e relações, tags compartilhadas e setas visuais. Exibir uma seta no grafo não cria vínculo nem backlink.
- **50–52 · NX-12.** Atender narrativas, investigações, história e planejamento pessoal. Combinar modo cronológico alternativo do canvas e área independente do projeto para eventos, categorias, intervalos e vínculos com cartões. Suportar dia/mês/ano, intervalos, datas aproximadas e calendários fictícios personalizados. Detalhar as regras dos calendários antes de definir o modelo.

## Imagens, notas e templates · Perguntas 33 a 42

- **33–36 · NX-10.** Criar cartões ao colar imagens copiadas da web, capturas de tela e arquivos copiados do Explorador, ou ao arrastar imagens da web e arquivos locais. Colar uma URL direta como texto fica fora do escopo. Posicionar no cursor, usar largura inicial padronizada e preservar proporções. Distribuir lotes em cascata, com confirmação obrigatória antes de importar 10 ou mais imagens. Agrupamento automático opcional fica para a entrega futura da galeria (35.1 e 35.2).
- **37–38 · NX-17.** Preservar o fluxo atual de imagem primeiro, com título e descrição opcionais. Ao selecionar uma imagem sem descrição, apresentar **Adicionar descrição** diretamente no cartão como nas notas. Hoje a pessoa só encontrou o acesso pelo lápis. O relato trata da descoberta da ação. Não há evidência de perda de texto.
- **39 · NX-20.** Lentidão durante toda a sessão de recorte com jogo aberto e aceleração gráfica desativada no Edge. Causa indeterminada. Deixar em observação, sem otimização preventiva. A correção dos campos de recorte NX-21 continua independente.
- **40 · NX-15.** Lista de tarefas com itens concluídos riscados. Permitir marcar e desmarcar diretamente no canvas fora da edição (40.1). Progresso e subtarefas ficam fora do recorte escolhido.
- **41 · NX-08.** Futuro construtor de cartões personalizados com campos, imagens, seções e propriedades. Detalhar junto à biblioteca de estilos.
- **42 · NX-31.** Galeria de múltiplas imagens no mesmo cartão como funcionalidade futura independente dos templates. Na importação atual, cada imagem gera seu próprio cartão.

## Grupos · Perguntas 27 a 32

- **27 · NX-14.** Mostrar nome enquanto se digita, cor e opacidade durante o ajuste e moldura acompanhando os membros durante a movimentação. Uma prévia cancelada não altera o histórico.
- **28 · NX-16.** Permitir setas entre grupos e entre grupo e cartão no mesmo canvas. Permitir vínculos navegáveis entre esses tipos, inclusive entre subcanvases do projeto, e menções por `[[nome do grupo]]`. Preservar a direção escolhida, sem backlinks automáticos. Uma seta só cria vínculo por ação explícita. Distinguir grupo e cartão homônimos pelo tipo e caminho.
- **29 · NX-25.** Arraste comum altera apenas a moldura. Com tecla modificadora, redimensionar proporcionalmente o conjunto, incluindo posições e dimensões dos membros. Definir tecla sem conflito com atalhos atuais e esclarecer se fontes e espessuras também escalam. Não pressupor mudança de associação ao redimensionar.
- **30 · NX-29.** Preferência para associação por arraste. Propor três modos em Configurações, manual, entrada automática ou entrada e saída automáticas. O padrão e a regra para molduras sobrepostas estão em aberto. Preservar um grupo por cartão e prever confirmação visual antes de soltar.
- **31.** Grupos aninhados ficam fora do escopo. Usar subcanvases para aprofundar a hierarquia.
- **32 · NX-30.** Reservar grupos recolhíveis para versão futura. Mostrar nome e quantidade na representação compacta, preservar relações externas e restaurar a disposição ao expandir.

Antes da implementação estrutural, decidir o tratamento de vínculos e setas quando o grupo se dissolve, inclusive ao retirar o penúltimo membro. O bloco estabelece comportamentos desejados. Consultar os pacotes do plano para a ordem de trabalho.

## Vínculos entre cartões · NX-18 e NX-19

**Decisão 26.1 a 26.4.** Combinar seção recolhível no cartão (A), gerenciamento lateral (B) e grafo local futuro (D). A janela dedicada (C da pergunta 26.1) fica fora da combinação escolhida. A navegação atravessa canvases e subcanvases do mesmo projeto. Todos os vínculos são unidirecionais. Não criar nem listar backlinks automáticos.

### Exemplo do que a pessoa vê

Em Personagens, Jason menciona Lucia no texto e aponta também para Organização X e Vice City. O título de cada destino abre o cartão correspondente. Os nomes de subcanvas abaixo servem para desambiguar a lista de destinos.

~~~text
Jason Duval
Investiga o caso com [[Lucia]].

▾ Vínculos (3)
  ↗ Lucia             · Personagens
  ↗ Organização X     · Organizações
  ↗ Vice City         · Localizações
~~~

Com a seção recolhida, fica visível apenas o indicador de quantidade abaixo do conteúdo. O texto continua navegável. Selecionar Jason e abrir Propriedades → Vínculos permite consultar e gerenciar os mesmos destinos sem expandir o cartão. Abrir Lucia não mostra Jason, a menos que a pessoa crie expressamente um vínculo de volta. Um vínculo por si só não declara parentesco, associação ou outra categoria semântica.

### Como um destino aparece

| Origem da ação | Efeito esperado |
|---|---|
| Mencionar com `[[Lucia]]` no conteúdo de Jason | Escolher o destino, renderizar a menção clicável e incluir Lucia nos vínculos de Jason. |
| Adicionar um vínculo no painel de Jason | Incluir o destino na lista de Jason. Não inserir texto no corpo por conta própria. |
| Desenhar uma seta | Manter apenas a conexão gráfica. Em suas propriedades oferecer **Criar vínculo** com origem e destino explícitos, inclusive em setas sem ponta ou bidirecionais. Não inferir reciprocidade. |
| Criar cartão de vínculo avulso | Exibir somente ícone e nome do destino. O atalho tem origem própria. Apenas estar perto de Jason não cria relação com ele. |

**Propostas operacionais para validar.** Iniciar recolhido, contar destinos distintos por cartão e identificar no painel se cada um vem de menção, vínculo explícito ou seta convertida. Duas menções a Lucia contam uma vez. Ao remover uma menção, manter as demais origens. Não editar o texto silenciosamente ao remover um vínculo pelo painel. Propor que apagar a seta após a conversão preserve o vínculo explícito. Confirmar esse último comportamento antes de implementar a exclusão.

**Aceite de navegação e dados.** Identificar pelo ID estável, distinguir homônimos pelo caminho e refletir renomeações. Abrir o subcanvas correto, centralizar e destacar o cartão, inclusive fora da área visível. Voltar recupera seleção e câmera da origem. Testar edição, desfazer/refazer, reabertura, importação com remapeamento e backup antigo. Destino excluído deve ficar identificável como indisponível, sem redirecionamento por nome. Registrar a decisão de persistência antes de alterar schemas.

**Futuro.** Grafo local sob demanda com vínculos de saída do cartão selecionado. O grafo global NX-11 é outra entrega. Avaliar também o modo C da pergunta 26.3, cartão com representação visual sincronizada do original, se viável. Antes disso definir desempenho, ciclos, acesso offline e limites de edição. Nenhuma prévia sincronizada é necessária para o atalho simples da beta 4.

## Conexões e desenho

- **NX-06 e NX-07.** O relato é sobre a borda invisível perceptível pela terminação rígida da seta. Permitir ancoragem livre no perímetro com atração por pontos estratégicos e opção de terminar dentro do cartão. Testar títulos sem fundo ou contorno. Proposta para conflito entre modos: preservar a âncora interna manual até a pessoa reativar o modo automático.
- **NX-26.** Bézier inicial, padrão alterável em Configurações. Reposicionamento automático inicialmente ativo e opção global de pontos fixos. Permitir por seta desviar de obstáculos e controlar sobreposição. Ao cruzar cartões, passar atrás por padrão. Validar a ponta interna em cartões opacos. Preservar trajetórias antigas.
- **NX-27 · Estilo desenhado à mão.** Na beta 4, aplicar apenas a setas conforme a pergunta 59. Em versão futura, conforme 26.5, oferecer estilo opcional para o canvas inteiro, com setas, formas, contornos de cartões e grupos e preenchimentos hachurados. Preservar estilo atual como padrão. Manter traços estáveis ao mover, ampliar, reabrir e exportar. Preservar texto legível, foco e área de interação. Definir cronograma e precedência sobre estilos individuais antes da execução.
- **NX-28 · Arredondamento dos cartões.** Incluir no escopo da beta 4. Ajustar o raio dos cantos nas propriedades, de 0 (quadrado) a cantos suaves. Independente da espessura e opacidade do contorno. Proposta de controle deslizante com campo numérico e restauração do padrão. Limitar visualmente à metade da menor dimensão, acompanhar recorte de imagem, fundo, contorno e seleção. Preservar o aspecto antigo quando o campo estiver ausente. Incluir no pincel, edição coletiva homogênea e padrão do tipo. Testar zero, intermediário, máximo, redução do cartão, histórico, backup, miniaturas e exportação. Manter formas geométricas específicas intactas.

## Decisões anteriores que alteram o plano

- O uso principal combina construção de universos, investigação e mapas mentais em subcanvases por contexto. Priorizar colar imagens criando cartões (NX-10), estilo em lote, tipografia e redimensionamento.
- **NX-01.** Na gravação de nota só com título, o inspetor mudou de 180 × 233 para 180 × 497 mantendo altura visual praticamente igual. Alinhar dimensões exibidas e renderizadas. Permitir crescimento e redução até o mínimo necessário ao conteúdo visível, sem encolher a fonte.
- **NX-21.** O valor 1 reaparece nos campos de recorte de imagem. Investigar esse caminho primeiro. **NX-04.** Predefinições e entrada livre até 100 px.
- **NX-03, NX-22 e NX-23.** Atração por proximidade e guias entre cartões. Menu com Para frente, Para trás, Para o topo e Para o fundo. Atalhos futuros. Rotação desejável para todos os elementos se couber na entrega.
- **NX-02, NX-05 e NX-24.** Copiar e colar estilo pelo menu e aplicar com pincel. Apenas entre cartões do mesmo tipo. Incluir dimensões, tipografia, formatação, alinhamento, cores, opacidades e raio. Preservar conteúdo e vínculos. Barra e painel para multisseleção homogênea. Nas setas incluir cor, espessura, trajetória, direção, tracejado, opacidade e tipografia do rótulo. Permitir texto flutuante com fundo e contorno transparentes.
- Definir manualmente um estilo padrão por tipo. Biblioteca de estilos nomeados junto aos templates em versão futura. Usar a hierarquia da pergunta 57.
