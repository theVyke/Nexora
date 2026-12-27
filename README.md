# Nexora

O Nexora é um aplicativo para organizar notas, imagens e ideias em um mapa visual. Seus projetos ficam salvos no navegador do seu computador.

## Como baixar e abrir no Windows 10 ou 11

1. **Abra a página de downloads.** Clique em [Releases do Nexora](https://github.com/theVyke/Nexora/releases) e localize a versão **v0.0.3-beta.1**.
2. **Baixe o aplicativo.** Abaixo da descrição dessa versão, procure a lista **Assets**. Se estiver recolhida, clique em **Assets** para expandir. Clique no arquivo **Nexora-0.0.3-beta.1-Windows.zip**. O item *Source code* contém o código do projeto, e o arquivo `.nxupdate` serve para atualizar uma instalação existente.
3. **Extraia o ZIP.** No Explorador de Arquivos, abra **Downloads**, clique com o botão direito no ZIP, escolha **Extrair tudo…** e confirme em **Extrair**.
4. **Inicie o Nexora.** Na pasta extraída, clique duas vezes em **Nexora.exe**. O aplicativo abrirá no navegador em `http://127.0.0.1:4174`. Mantenha a janela do iniciador aberta enquanto usa o Nexora.
5. **Crie seu primeiro mapa.** Clique em **Novo projeto**. Para voltar a ele outro dia, abra **Nexora.exe** e use o mesmo navegador e perfil.

Já usa uma versão anterior? Consulte o [guia de backup, atualização e recuperação](docs/distribuicao-beta-003.md) antes de trocar de instalação.

## Para desenvolvedores · executar a partir do código

Com Node.js e `npm` instalados, instale as dependências travadas na raiz do projeto:

```powershell
npm.cmd ci
```

Comandos disponíveis:

- `npm.cmd run dev` — servidor de desenvolvimento em `http://127.0.0.1:5173` (rotas `/`, `/demo` e `/editor`)
- `npm.cmd run typecheck` — verificação estrita de tipos TypeScript
- `npm.cmd run build` — compilação de produção em `dist/`
- `npm.cmd test -- --run` — testes unitários e de integração (Vitest + React Testing Library)
- `npm.cmd run test:e2e` — testes E2E com Playwright usando Microsoft Edge local na porta `4174` (defina `NEXORA_E2E_PORT=5173` para usar `5173`)

### Projetos pessoais e demonstração

Em **/** escolha **Novo projeto**. O primeiro canvas sugere **Início**. Clique no nome do projeto no caminho superior para voltar. Use **Demonstração · Mar de Vidro** para abrir **/demo** e **Meus projetos** para voltar. **/editor** continua abrindo Porto das Brumas.

Use o mesmo navegador, perfil, endereço e porta para recuperar os dados locais. Para transportar o projeto entre perfis, use o backup JSON descrito abaixo.

### Conexões · F07

- Selecione uma linha ou seu rótulo. Em **Propriedades**, edite a descrição e confirme com Ctrl+Enter ou saindo do campo. Esc descarta a edição em andamento. A seta pode apontar para a origem, para o destino ou ficar oculta sem trocar os cartões de lugar.
- Arraste uma das pontas para um conector de outro cartão ou para outro lado do mesmo cartão. Esc cancela. Soltar no vazio, ligar um cartão a ele mesmo ou repetir um par de cartões mantém a conexão original.
- Escolha **Ortogonal reto** e arraste a alça de um trecho para contornar um cartão. O quadro guarda um desvio por conexão. Ajustar outro eixo substitui o desvio anterior. Mover uma só ponta mantém o desvio fixo no quadro. Mover as duas juntas leva o desvio com elas.
- Use **Restaurar trajeto automático** para remover o ajuste. Desfazer e Refazer funcionam por gesto. O backup JSON inclui o desvio e a descrição.

### Grupos e navegação · F06

- Clique em um cartão e use **Shift + clique** para incluir ou retirar outros da seleção. Selecione pelo menos dois cartões livres e escolha **Agrupar**. Defina nome, cor e opacidade.
- Arraste o título ou a borda da moldura para mover o grupo. Esc cancela o arraste. Mover um cartão individualmente mantém sua associação. **Editar grupo** permite adicionar e remover membros.
- Um cartão pertence a um grupo por vez. Se restar apenas um membro, o grupo se desfaz. **Desagrupar** preserva cartões e conexões.
- Abra o painel pelo **N**. Use **Buscar canvases** para localizar um quadro na árvore. Em **Elementos**, filtre por tipo ou grupo e clique em um resultado para centralizá-lo. **Fixar painel** mantém a navegação aberta ao trocar de canvas durante a sessão.

### Imagens locais · F05

1. Selecione **Imagem** e clique no quadro para escolher um PNG, JPEG ou WebP. O limite é 10 MiB por arquivo, 16.384 pixels por lado e 67.108.864 pixels no total. Cancelar deixa o quadro intacto.
2. Na barra do cartão, use **Editar imagem**, **Mostrar detalhes** ou **Ampliar imagem**. As fotos entram com os detalhes recolhidos. Duplicar compartilha o arquivo, mantendo os dados de cada cartão independentes.
3. Aguarde **Salvo localmente**. O navegador guarda o arquivo no IndexedDB do perfil e da origem atual. Para reabrir sem internet, mantenha o servidor local no mesmo endereço e porta. Não apague os dados do site sem uma cópia externa.
4. Exporte o projeto em JSON para transportar as fotos. Cada arquivo próprio entra uma vez no pacote, com verificação SHA-256. O limite é 100 MiB para o JSON completo, incluindo a expansão dos dados em Base64. O conteúdo fica legível para quem tiver acesso ao arquivo.

### Propriedades · F04

Escolha **Forma** na barra, selecione **Retângulo** ou **Círculo** e clique no quadro ou arraste para definir o tamanho. Esc cancela a inserção. As formas e os estilos acompanham o backup JSON.

Na barra de uma nota selecionada, abra **Propriedades**. Edite o título e as dimensões e clique em **Aplicar**. Ajuste **Fundo**, **Contorno** e **Opacidade do preenchimento**. Em 0%, o cartão continua sendo uma nota com borda e conteúdo editável. **Texto livre** é uma apresentação separada. Use **Restaurar padrão** para recuperar as cores e a opacidade originais.

### Manipular cartões · F03

- Selecione um cartão e arraste uma das oito alças ou escolha **Redimensionar** para digitar medidas. Esc cancela o gesto. Desfazer reverte o gesto inteiro. O texto pode exigir altura adicional.
- **Duplicar cartão** ou Ctrl+D cria uma cópia deslocada, sem copiar as conexões. A cópia de um vínculo aponta para o mesmo destino.
- Delete solicita confirmação por padrão. Se dispensar o aviso, reative-o em **Configurações** no Dashboard. Desfazer restaura o cartão e as conexões removidas.
- Remover um vínculo mantém o canvas de destino. Para excluir um subcanvas, use a navegação do projeto e confira as regras de F02.

### Organização e backup · F02

- No editor pessoal, abra o painel pelo N. **Novo canvas** cria outra raiz no mesmo projeto. Para criar um filho, use **Criar subcanvas** no quadro. Renomeie o projeto ou o canvas atual pelo painel.
- No Dashboard pessoal, **Exportar** salva o projeto inteiro em JSON. Aguarde a confirmação de salvamento das edições antes de exportar. Mantenha o arquivo em outro local. O arquivo contém os textos do projeto em formato legível.
- Em **Importar projeto**, escolha um arquivo e confira a prévia. Ao confirmar, o Nexora cria uma cópia com novos identificadores e ajusta os vínculos. Se o nome já existir, um sufixo identifica a cópia. Abra o resultado em Recentes e confira os dados antes de descartar qualquer original.
- O formato nexora-workspace-backup v1 inclui hierarquia, posições, câmera, grupos, conteúdo, conexões e imagens importadas. A demonstração pode usar recursos locais da aplicação. Dados de navegação do perfil e preferências do navegador ficam de fora. Versões desconhecidas são rejeitadas, sem migração implícita.
- A estimativa de espaço é do navegador. Mesmo quando a persistência é concedida, limpar o site ou perder o perfil pode apagar os dados. Guarde backups atualizados.

### Exclusões

No painel, **Excluir canvas** bloqueia quadros com filhos, vínculos recebidos e a última raiz. Remover um filho permitido remove também seu cartão no pai e as linhas associadas. No Dashboard pessoal, limpe a busca e use a lixeira em Recentes para remover o projeto inteiro. É necessário digitar o nome exato. A exclusão é permanente. Exporte antes e guarde o arquivo.

## Wireframe local

Na raiz do projeto, execute:

```powershell
python -m http.server 4173 --bind 127.0.0.1 --directory prototype
```

Abra [o protótipo](http://127.0.0.1:4173/#/) para explorar o workspace Mar de Vidro ou [o primeiro acesso](http://127.0.0.1:4173/?cenario=vazio#/) para começar com um workspace vazio. As alterações ficam na sessão e são reiniciadas ao recarregar.

Use a roda do mouse para ajustar o zoom e arraste o fundo para selecionar por área. Segure **Espaço** enquanto arrasta para mover a vista. As setas e as teclas +/− também funcionam com o quadro em foco. O botão **Atalhos** reúne os comandos do editor.

Use os botões **Projetos** e **Canvases** na barra global para explorar outros projetos enquanto trabalha. Clique no ícone do **Nexora**, no topo esquerdo, para exibir ou recolher o painel lateral. Ao reabrir, você retoma a última visualização, com a consulta de projetos preservada. A busca do Dashboard e do painel de projetos ignora acentos e ordena as correspondências por relevância.

**Criar subcanvas**, no editor, seleciona o novo cartão no quadro pai. Abra com duplo clique ou **Enter**. **Vincular canvas** cria um cartão para um destino existente. O menu de contexto oferece **Remover vínculo**.

Para executar os testes com Python, Playwright e Edge instalados, rode `python prototype/tests.py` em outro terminal com o servidor em execução.

Selecione dois ou mais cartões livres e use **Agrupar** em Propriedades, no menu de contexto ou com **Ctrl/⌘ + G**. Arraste o título ou a borda da moldura para mover o grupo. Para adicionar cartões a um grupo existente, selecione os cartões livres e escolha o grupo de destino em **Propriedades**. Abra **Elementos** na barra lateral para localizar cartões e grupos do canvas atual por texto, tipo ou grupo. As alterações duram até recarregar a página.

Para experimentar a criação, abra Porto das Brumas, escolha **Texto**, **Imagem**, **Vídeo** ou **Forma** na barra e clique no quadro. Com a ferramenta ativa, **Enter** insere no centro e **Esc** cancela. Arraste um elemento ou ajuste posição e tamanho em **Propriedades**.

Selecione uma imagem ou um vídeo e use **Adicionar detalhes** no cartão, em **Propriedades** ou no menu de contexto. O editor é o mesmo das notas de texto, com título, subtítulo, listas e links. Use **Ctrl/⌘ + Enter** ou clique fora para confirmar e **Esc** para cancelar. Para editar novamente, dê um duplo clique no texto ou pressione **Enter** com o cartão em foco.

Ao inserir um vídeo, escolha um arquivo local de até **100 MB** em um formato que seu navegador consiga reproduzir. O cartão mostra uma miniatura estática. Use **Reproduzir** para abrir o player ampliado. O botão **Fechar** e a tecla **Esc** interrompem a reprodução. Cada abertura começa do início. O arquivo fica disponível até recarregar a página.

Por padrão, o cartão mostra uma prévia dos textos longos. Clique nele para ler tudo. Use o alfinete **Manter texto expandido** para exibir o texto inteiro mesmo sem seleção. A escolha vale só para aquele cartão. **Ocultar detalhes** preserva o conteúdo para quando você escolher **Mostrar detalhes**.

Em **Recortar imagem**, arraste para desenhar a área visível. Mova a seleção pelo centro, ajuste as oito alças ou use os campos percentuais. Para desenhar outra área, arraste fora do retângulo. **Aplicar recorte** confirma os ajustes de uma vez. Reabra o recorte para refiná-lo ou use **Restaurar imagem inteira** para recuperar o original.

Use **Conectar** para escolher a origem e o destino no mesmo canvas. Pelo teclado, use **Tab** para focar cada elemento e **Enter** para confirmar. Selecione a linha ou o marcador da conexão para editar o rótulo e a direção ou excluir a ligação em **Propriedades**.

Em **Configurações**, use **Simular falha de salvamento** com um canvas aberto para verificar o estado de erro e a ação **Tentar novamente**.
