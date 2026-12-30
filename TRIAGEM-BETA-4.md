# Nexora · Triagem T0 da beta 4

## 1. Ambiente e revisão de referência

- **Branch / revisão:** `main...origin/main` · `79c6580c754ceb944e58b592b0e9f5578051e34660e8d3c0bc2c49dba4f13b44` (coincide com `79c6580` citado em [PLANO-BETA-4.md](PLANO-BETA-4.md))
- **Versão em `package.json`:** `0.0.3-beta.3`
- **SO / shell:** Windows · PowerShell 5.1
- **Estado prévio do checkout (preservado):**
  - `M PRODUCT.md`
  - `?? DECISOES-BETA-4.md`
  - `?? PLANO-BETA-4.md`
- **Configuração Playwright:** [playwright.config.ts](playwright.config.ts) (`channel: 'msedge'`, `headless: true`, `viewport: 1440×900`, Vite em `http://127.0.0.1:4174`).
- **Configuração Vitest:** [vitest.config.ts](vitest.config.ts) (`jsdom`, inclui `tests/unit/**/*.test.{ts,tsx}`, `tests/integration/**/*.test.{ts,tsx}` e `src/**/*.test.{ts,tsx}`).
- **Restrição de execução observada:** no sandbox padrão, o Vite do Playwright falhou com `listen EACCES: permission denied 127.0.0.1:4174`; a execução fora do sandbox (apenas localhost, sem rede externa) passou normalmente.
- **Divergência documental preservada:** a [Especificação Mestre v2.0](docs/especificacao-mestre-v2.0.md) registra a etapa inicial de prototipação e identidade conceitual; a beta executável reside em `src/` (React, XYFlow, Tiptap e Dexie) e mantém a identidade visual vigente.

## 2. Roteiro sintético determinístico (T0)

Usar perfil isolado do navegador e apenas dados sintéticos (sem projetos pessoais):

1. **Projeto base:** criar `T0 Referência Sintética` com canvas raiz `Referência` (para o cenário automatizado) e, no roteiro completo manual/comparativo, dois canvases (`Personagens`, `Organizações` e subcanvas `Localizações`).
2. **Imagens (B3 / NX-10, NX-17 e B2 / NX-21):** inserir `public/cais-velho.jpg` no cursor, selecionar o cartão, verificar se `Adicionar descrição` aparece diretamente sem abrir o lápis e abrir `Recortar` para limpar `Largura (%)` e `Altura (%)`.
3. **Notas e tipografia (B2 / NX-01, NX-04):** criar nota só com título e nota longa, redimensionar pelas alças `n`, `w`, `nw` e `se` em 50%, 100% e 200% de zoom (e comparar com 250% citado no relato), testar limites de fonte acima de 40 px.
4. **Histórico de estilo (B1 / NX-13):** abrir `Propriedades` de nota, grupo e seta; alternar amostras, arrastar cor e opacidade, editar hexadecimal e rótulo; contar passos de `Ctrl+Z` e `Ctrl+Y` até o estado inicial.
5. **Conexões e grupos (referência cruzada):** criar conexão entre duas notas para confirmar `path` inicial (`rounded` na beta 3) e editar nome/cor/opacidade de um grupo.

## 3. Pontos de entrada e símbolos investigados (B1 a B3)

| Pacote / ID | Módulo / arquivo | Símbolos principais | Evidência observada na revisão `79c6580` | Testes existentes / ponto de extensão |
|---|---|---|---|---|
| **B1 · NX-13** | [useCanvasHistory.ts](src/stores/useCanvasHistory.ts) | `useCanvasHistory`, `createCanvasHistory`, `commit`, `undo`, `redo`, `flush`, `retry`, `SAVE_DELAY` | `commit()` sempre empilha em `past` e limpa `future` se `next !== current`. Não agrupa por gesto (a fronteira pertence aos componentes). | [history.test.ts](tests/unit/history.test.ts) |
| **B1 · NX-13** | [NodeInspector.tsx](src/features/board/overlays/NodeInspector.tsx) | `ColorField`, `beginPreview`, `cancelPreview`, `commitPreview`, `onPreviewChange`, `handleOpacityPercentChange` | Apenas o `ColorField` de **Contorno** (linha ~914) recebe `onPreviewChange={onBorderPreviewChange}`. **Fundo**, **Cor do título** e **Opacidade** (`handleOpacityPercentChange`, linha 689) disparam `onUpdateStyle` diretamente a cada `onChange`! | [borderPreview.test.tsx](tests/unit/borderPreview.test.tsx), [properties.spec.ts](tests/e2e/properties.spec.ts) |
| **B1 · NX-13** | [GroupControls.tsx](src/features/board/GroupControls.tsx) | `GroupStyleFieldsProps`, `onNameChange`, `onColorChange`, `onOpacityChange` | Inputs de cor (`type="color"`, linha 149) e opacidade (`type="range"`, linha 204) propagam diretamente via `onChange`; precisa auditar prévia vs commit por gesto concluído. | [groupActions.test.ts](tests/unit/groupActions.test.ts), [groups.spec.ts](tests/e2e/groups.spec.ts), [group-members.spec.ts](tests/e2e/group-members.spec.ts) |
| **B1 · NX-13** | [ConnectionInspector.tsx](src/features/relations/ConnectionInspector.tsx) | `previewColor`, `finishColorPreview`, `onPreviewColor`, `onChange` | Já possui fluxo parcial de `previewColor`/`finishColorPreview` com `onBlur`/`Enter`/`Escape`; verificar se cada `onChange` do `input type="color"` ou sliders/rótulo gera entrada extra. | [ConnectionInspector.test.tsx](src/features/relations/ConnectionInspector.test.tsx), [edge-properties.spec.ts](tests/e2e/edge-properties.spec.ts) |
| **B1 · NX-13** | [Board.tsx](src/features/board/Board.tsx) | `handleUpdateNodeStyle`, `onPreviewColor`, `onBorderPreviewChange` (linhas 3472–3560) | Conecta os três inspetores ao estado do canvas e ao `useCanvasHistory`. | — |
| **B2 · NX-01** | [Board.tsx](src/features/board/Board.tsx), [resize.ts](src/features/board/resize.ts) | `resizeSessionRef`, `resizePreview`, `getResizeLimits`, `measureNodeDomHeight` (`Board.tsx:1473-1506`) | `useLayoutEffect` reajusta `height` e `y` quando `autoContentHeight` está ativo e `domHeight > resizePreview.rect.height`; separar medição DOM de altura do modelo para diagnosticar salto 233 → 497. | [resize.spec.ts](tests/e2e/resize.spec.ts) |
| **B2 · NX-04** | [noteFonts.ts](src/core/domain/noteFonts.ts) | `noteFontSizes`, `noteFontSizeSchema`, `cardTypographySchema` | `noteFontSizes` vai até `40` e `noteFontSizeSchema = z.number().int().min(10).max(40)`. Bloqueia entradas até `100 px`. | Testes unitários a estender |
| **B2 · NX-21** | [ImageCropDialog.tsx](src/features/board/overlays/ImageCropDialog.tsx) | `handleFieldChange` (linhas 359–382), `draft`, `setDraft`, inputs `type="number"` (linhas 534–589) | **Causa raiz confirmada:** `Number('')` retorna `0` (`Number.isFinite(0) === true`). Em seguida `clamp(0 / 100, MIN_CROP_SIZE, ...)` força `0.01` (`"1"`), impedindo campo vazio temporário. | [c4Crop.test.tsx](tests/unit/c4Crop.test.tsx), [images.spec.ts](tests/e2e/images.spec.ts), [t0-baseline.spec.ts](tests/e2e/t0-baseline.spec.ts) |
| **B3 · NX-10** | [useImageInsertion.ts](src/features/board/useImageInsertion.ts) | `useImageInsertion`, `handleFileChange`, `computeInitialImageSize`, `ACCEPTED_IMAGE_TYPES` | Atende apenas `<input type="file">` único (`event.target.files?.[0]`). Não há handler de `paste` ou `drop` em `Board.tsx` ou `useImageInsertion.ts`. | [imageRepository.test.ts](tests/unit/imageRepository.test.ts), [images.spec.ts](tests/e2e/images.spec.ts) |
| **B3 · NX-17** | [ImageNode.tsx](src/features/board/nodes/ImageNode.tsx), [TextNode.tsx](src/features/board/nodes/TextNode.tsx) | `showDetails`, `hasRichCaption`, `hasPlainDescription`, `canAddDesc` | `TextNode.tsx` (linhas 231–249) renderiza o botão `Adicionar descrição` diretamente. `ImageNode.tsx` não possui essa ação fora do lápis de edição. | [images.spec.ts](tests/e2e/images.spec.ts), [t0-baseline.spec.ts](tests/e2e/t0-baseline.spec.ts) |
| **Referência (B6 · NX-26)** | [Board.tsx](src/features/board/Board.tsx) | criação de `nextEdge` (linha 583) | `path: 'rounded'` hardcoded na criação de novas conexões. | [edge-properties.spec.ts](tests/e2e/edge-properties.spec.ts) |

## 4. Checagens executáveis e linha de base observada

### Comandos executados

```powershell
# 1. Typecheck e suíte unitária direcionada (executado no sandbox)
npm.cmd run typecheck; npm.cmd test -- --run tests/unit/history.test.ts tests/unit/groupActions.test.ts tests/unit/tags.test.ts tests/unit/borderPreview.test.tsx tests/unit/c4Crop.test.tsx tests/unit/c5Backup.test.ts src/features/relations/ConnectionInspector.test.tsx

# 2. Teste sintético de referência T0 — modo regular (tolera correções futuras de NX-17/NX-21)
npm.cmd run test:e2e -- t0-baseline.spec.ts --workers=1

# 3. Teste sintético de referência T0 — conferência explícita dos comportamentos legados da beta 3 (79c6580)
$env:NEXORA_ASSERT_BETA3_BASELINE='1'; npm.cmd run test:e2e -- t0-baseline.spec.ts --workers=1; Remove-Item Env:NEXORA_ASSERT_BETA3_BASELINE
```

### Como executar e interpretar [t0-baseline.spec.ts](tests/e2e/t0-baseline.spec.ts)

- **Modo regular (padrão):** verifica a operação ponta a ponta (criar projeto/canvas, inserir imagem, selecionar, abrir `Recortar imagem`, limpar `Largura (%)` e `Altura (%)`, cancelar, salvar localmente e ausência de `pageerror`/`console.error`). Registra os valores observados em `test.info().annotations` (`NX-17-baseline` e `NX-21-baseline`) sem falhar quando **NX-17** ou **NX-21** forem corrigidos.
- **Modo referência legada (`NEXORA_ASSERT_BETA3_BASELINE=1`):** além das verificações operacionais e anotações, exige os dois resultados legados da revisão `79c6580` (`directAddDescVisible === false`, `observedWidthAfterClear === "1"` e `observedHeightAfterClear === "1"`). Após a correção de NX-17 ou NX-21, esse modo deve falhar — o que confirma mudança do comportamento legado.
- **Ambiente:** executar fora do sandbox se o Vite acusar `listen EACCES: permission denied 127.0.0.1:4174`. Em PowerShell, remover a variável de ambiente após o uso para não afetar execuções posteriores na mesma sessão.

### Resultados reais

| Checagem | Resultado | Evidência resumida |
|---|---|---|
| `npm.cmd run typecheck` | Passou (`exit 0`) | `tsc --noEmit` sem erros na revisão `79c6580`. |
| Vitest direcionado (7 arquivos) | Passou (`exit 0`, **68/68** testes, 6.48s) | `c5Backup` (5), `groupActions` (18), `history` (10), `tags` (7), `c4Crop` (6), `borderPreview` (11), `ConnectionInspector` (11). |
| Playwright [t0-baseline.spec.ts](tests/e2e/t0-baseline.spec.ts) (regular) | Passou (`exit 0`, **1/1**, 2.2s) | Fluxo operacional e gravação local validados no Edge headless sem erros de execução; anotações capturadas sem travar futuras correções de NX-17/NX-21. |
| Playwright [t0-baseline.spec.ts](tests/e2e/t0-baseline.spec.ts) (`NEXORA_ASSERT_BETA3_BASELINE=1`) | Passou (`exit 0`, **1/1**, 2.1s) | Confirmou empiricamente na beta 3 (`79c6580`, Edge headless): `directAddDescVisible = false` (**NX-17**) e limpar `Largura (%)` / `Altura (%)` retorna `"1"` (**NX-21**). Sem `pageerror` ou `console.error`. |

### Classificação inicial dos cenários verificados

| ID | Classificação | Observado na beta 3 (`79c6580`) |
|---|---|---|
| **NX-21** | Reproduzido (automatizado + código) | Limpar `Largura (%)` ou `Altura (%)` em `ImageCropDialog` regrava `"1"` imediatamente por `Number('') === 0` + `clamp` para `MIN_CROP_SIZE`. |
| **NX-17** | Reproduzido (automatizado + código) | Imagem recém-inserida selecionada não exibe botão direto `Adicionar descrição` (diferente de `TextNode`). |
| **NX-13** | Confirmado por leitura de código (falta E2E/DOM real) | `Fundo`, `Cor do título` e `Opacidade` em `NodeInspector` não usam o fluxo `onPreviewChange` que já existe para `Contorno`. |
| **NX-04** | Confirmado por leitura de código | Schema e presets em `noteFonts.ts` estão travados em `max(40)`. |
| **NX-10** | Confirmado por leitura de código | `useImageInsertion.ts` aceita apenas arquivo único via `<input type="file">`. |
| **NX-26** | Confirmado por leitura de código | Nova conexão nasce com `path: 'rounded'` em `Board.tsx:583`. |

## 5. Lacunas e o que exige teste manual

### Ainda não executado em navegador nesta T0
- Suítes E2E existentes (`resize.spec.ts`, `edge-properties.spec.ts`, `images.spec.ts`, `groups.spec.ts`, `group-members.spec.ts`, `f09-restore.spec.ts`) não foram reexecutadas integralmente nesta triagem.
- **NX-01:** reprodução exata a 250% de zoom da nota só com título mudando de `180 × 233` para `180 × 497` no inspetor.

### Exige teste manual (comportamento real de SO/navegador/UX)
- **NX-13 (`input type="color"` nativo no Edge):** verificar quantos eventos `input`/`change` e callbacks React disparam durante o arraste dentro do seletor nativo de cores com mouse e teclado, além do cancelamento pela janela nativa.
- **NX-10 (área de transferência e drag-and-drop reais):** colar imagem da web, captura de tela (Print Screen / Win+Shift+S), arquivos copiados do Explorador e arraste externo de navegador/Explorador; validar CORS e recusa de URL colada como texto.
- **NX-20 (observação):** manter fora da fila; só investigar se lentidão no recorte reaparecer em uso real.
- **Roteiro pessoal T0 (etapas 1 a 5):** executar manualmente com pessoa usuária para registrar impedimentos, contornos manuais e fluidez subjetiva em 1280×720, 1440×900, 1920×1080 e zoom 200% (tema claro e escuro).

## 6. Primeira tarefa codificável de B1

**Alvo:** **B1 · NX-13** — estender o padrão de prévia/confirmação já existente em `ColorField` (`onPreviewChange`) para **Fundo**, **Cor do título** e **Opacidade** em [NodeInspector.tsx](src/features/board/overlays/NodeInspector.tsx) (e respectivo encaminhamento de prévia em [Board.tsx](src/features/board/Board.tsx)).

- **Motivo:** [NodeInspector.tsx](src/features/board/overlays/NodeInspector.tsx) já implementa `beginPreview` / `cancelPreview` / `commitPreview` para `Contorno`; reutilizá-lo é a menor mudança isolada que resolve múltiplos commits indevidos no histórico (`useCanvasHistory`) sem alterar o contrato do store.
- **Arquivos permitidos na primeira fatia:** [NodeInspector.tsx](src/features/board/overlays/NodeInspector.tsx), [Board.tsx](src/features/board/Board.tsx), [borderPreview.test.tsx](tests/unit/borderPreview.test.tsx) e, se aplicável, [properties.spec.ts](tests/e2e/properties.spec.ts).
- **Critério de aceite:** em uma única abertura do inspetor, arrastar opacidade/cor ou editar hexadecimal passando por vários valores gera apenas **1** entrada no histórico ao confirmar; cancelar (`Esc`) não altera o histórico nem perde `redo`; um `Ctrl+Z` retorna ao valor anterior e `Ctrl+Y` refaz exatamente.
- **Sequência imediata após essa fatia:** auditar e alinhar `GroupControls.tsx` e `ConnectionInspector.tsx` no mesmo contrato de prévia/commit antes de avançar para **B2** (`NX-21`, `NX-04`, `NX-01`).
