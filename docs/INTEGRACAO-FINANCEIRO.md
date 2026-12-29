# Integração do Financeiro ao app principal

> **Nota (29/12/2026):** o domínio, os testes `node:test` e o CSS saíram de `previews/controle-financeiro/`
> para `src/features/finance/domain/` e `styles/` (ver `src/features/finance/README.md`). As menções a
> `previews/` abaixo são históricas.

Plano de 06/12/2026. Estado de partida: a preview (`previews/controle-financeiro/`)
tem Compras + Financeiro + espaço pessoal/compartilhado e sincronização. O app principal
(`src/`) tem acesso por licença, administração, PWA com atualização e testes, mas o
Financeiro dele é só um guia de planilhas (`FinancePage.tsx`).

## Decisão

**O app principal continua sendo a casa. A preview entra nele; o caminho de dados só
local deixa de existir em produção e o guia de planilhas muda para `/planilhas`.** Não recomendo aposentar o app principal e promover a
preview.

Por quê:

- O que o principal tem e a preview não tem é a parte difícil de refazer: login e
  licença (`src/access`, ~2,4 mil linhas), `/admin`, privacidade, lease offline de 7
  dias, service worker com atualização que preserva rascunhos, limite de tamanho de JS,
  e2e de acesso e hospedado.
- O que a preview tem e o principal não tem é o Financeiro (~6,5 mil linhas de JS puro,
  12 arquivos de teste) e o runtime de espaços (`shared/workspaces`). Isso se leva para o
  principal sem reescrever.
- A preview já usa as mesmas telas de compras (`src/features/*`) dentro de um iframe,
  com o repositório trocado por `WorkspaceClient.shopping()`. Ou seja, o principal já
  aceita esse repositório sem mudar as telas.
- Promover a preview obrigaria a recriar acesso, admin, PWA e testes dentro de uma casca
  em JS puro com iframe. É mais trabalho e mais risco do que o caminho acima.
- Não há usuários, então não há migração de dados antigos. Isso permite remover o que
  sobrar, em vez de manter compatibilidade.

## O que fica de cada lado

| Peça                                                             | Origem                        | Destino                            |
| ---------------------------------------------------------------- | ----------------------------- | ---------------------------------- |
| Login Google, licença, lease, `/admin`, privacidade, PWA         | principal                     | fica                               |
| Telas de compras (listas, produtos, backup, comparador)          | principal                     | fica, com repositório de espaços   |
| Espaços pessoal/compartilhado, fila, sincronização               | preview (`shared/workspaces`) | entra                              |
| Financeiro (resumo, lançamentos, contas fixas, metas)            | preview                       | entra                              |
| Lançamento automático ao finalizar lista                         | preview                       | entra junto                        |
| Login próprio da preview (`stagingEnvironment`)                  | preview                       | **sai**, usa a sessão do principal |
| Iframe de compras e casca `shell.js`                             | preview                       | **sai**                            |
| Guia de planilhas (`FinancePage.tsx`, `CopyTemplateLink`)        | principal                     | muda para `/planilhas`             |
| Repositório Dexie local para conta logada, `legacy-migration.ts` | principal                     | **sai** em modo protegido          |

## Fases

Cada fase termina com testes verdes e pode ir para a preview sem afetar o app oficial.

1. **Decisões e regras** (sem código). Atualizar `CLAUDE.md` e `AGENTS.md`: hoje dizem
   "login não faz backup nem sincronização, não mover compras para o Supabase", o que a
   preview contradiz. Fixar o contrato de offline (ver "Pontos abertos").
2. **Dados.** Em modo protegido, `RepositoryProvider` passa a usar o repositório de
   espaços, com o transporte alimentado pela sessão do `src/access`. Um só cliente
   Supabase. O repositório Dexie continua para modo não protegido e para os e2e atuais.
   Critério: e2e de compras e `e2e-access` passam; compras sincronizam entre dois
   aparelhos.
3. **Financeiro como rota.** Rota `/financeiro` carrega o Financeiro da preview, em chunk
   lazy. Primeiro como ponte (o `app.js` atual montado num componente React, com o HTML
   do `index.html` extraído para um template), sem reescrever lógica. Move o guia de
   planilhas para `/planilhas`. Critério: `user-interface-browser-check` equivalente no app principal e
   `finance-*.test.mjs` verdes.
4. **Navegação e espaços.** Troca de área (Compras/Financeiro), gaveta, troca
   pessoal/compartilhado, convite e saída da conta dentro do `Root`/`App`. Remove
   `shell.js`, o iframe e `shopping.tsx`.
5. **Acabamento.** Layout de 280 a 844 px (`e2e/responsive.spec.ts`), foco, offline,
   atualização do service worker sem perder rascunho, backup v5 cobrindo (ou excluindo
   de propósito) o Financeiro.
6. **Piloto e liberação.** Duas contas Google reais, depois PR para `main`, CI verde
   (inclui `workspaces-db.yml`), autorização do titular para migrações e deploy.
7. **Opcional, depois.** Reescrever o Financeiro em React por tela, só se a ponte
   atrapalhar manutenção. Não é pré-requisito.

## Decisões do titular (06/12/2026)

Objetivo novo: integrar tudo ao app principal e fazer **tudo funcionar offline depois de um
primeiro acesso com internet**. Isso substitui a regra antiga de que compras não sincronizam
(`CLAUDE.md` e `AGENTS.md` já atualizados).

- **Offline:** 7 dias de autorização (`lease.ts`). No espaço **pessoal** o lease do servidor já
  é de até 7 dias. No espaço **compartilhado** o servidor e o cliente limitam a 24 h
  (`lease.mjs`): é uma regra de segurança contra membro removido continuar offline. **Decisão:** o compartilhado fica em 24 h. Depois disso, sem rede, o espaço compartilhado
  pede reconexão; o pessoal segue por 7 dias.
- **Primeiro acesso:** exige internet (login, licença e download do espaço).
- **Planilhas:** o guia sai de `/financeiro` e continua em outra rota (`/planilhas`).
  `/financeiro` passa a ser o Financeiro novo. Conferir links externos e `marketing/`.
- **Modo local sem conta:** só para testes e desenvolvimento. Em produção, tudo exige login.

## Fase 2: estado (06/12/2026)

Feito, atrás da flag `VITE_WORKSPACES=1` (desligada por padrão, sem efeito no app oficial):
`shared/workspaces/open.mjs` (abertura do espaço, extraída de `runtime.mjs`),
`src/access/workspace.ts` (ponte com a sessão do acesso), `workspaceConfig` em
`src/access/config.ts`, `guardRepository` e `WorkspaceTree` em `AccessBoundary`. Com a flag
ligada, o app pula a migração do legado e abre o espaço da conta (cache local primeiro).
Medido: JS total 233,1 KiB (flag off) e 247,5 KiB (flag on), antes do Financeiro.
Falta para ligar em produção: chave pública de assinatura dos espaços, origem do app
principal permitida na Edge Function `workspaces` e deploy dela.

## Fase 3: estado (07/12/2026)

Feito (3a, `fe11e70`: `mountFinance`; 3b, este passo): HTML do Financeiro em `previews/controle-financeiro/partials/`
(a preview e o app principal usam os mesmos trechos); `src/features/finance/pages/FinanceApp.tsx` monta o
Financeiro na rota `/financeiro` quando `VITE_WORKSPACES=1` (senão a rota segue com o guia de planilhas;
o guia também está em `/planilhas`). O CSS da preview entra isolado em `.finance-root` por `@scope`
(`tools/scope-finance-css.mjs`, plugin do Vite). `mountFinance` aceita `signal` para cancelar a montagem.
Medido com a flag ligada: chunk inicial 219,7 KiB, JS total 276 KiB.
Fase 4a (`9511b72`): troca de espaço e estado da sincronização no cabeçalho. Fase 4b (`80a16c0`): `/espaco`.
Fase 4c: rotas `/financeiro/<tela>` (mesmos nomes da preview: `transactions`, `planning/budget`,
`more/wealth`, `analysis`...), sincronizadas com a tela escolhida dentro do Financeiro; barra
"Mais do Financeiro" (Análises, Patrimônio, Contas, Categorias, Formas de pagamento) no lugar da gaveta.
Fase 4d (07/12/2026): removidos a casca da preview (`shell.js`, `shell.css`, `index.html`, `build.mjs`, `workspace-ui.mjs`,
`finance-boot.mjs`), o iframe de compras (`shopping.*`), `runtime.mjs`, `real.mjs`, `connection.mjs` e os oito checks de
navegador que dependiam do servidor da preview. Ficam em `previews/controle-financeiro/` o domínio, `app.js`, CSS e
`partials/` do Financeiro. A configuração conectada da preview (chave pública e origem) está em `connected-preview.json`
no commit `98db566`. **Pendente:** o projeto Pages `vertice-financeiro-preview` publica esta branch automaticamente e o
`build.mjs` não existe mais, então o próximo push falha o build lá (o último deploy continua no ar); desligar a publicação
automática é decisão no Cloudflare. Também falta um check de interface no app principal (fase 5/6) no lugar dos removidos.
Falta: check de interface no app principal com conta real (e2e), fase 4 (navegação, troca de espaço,
convite; o bloco de backup do Financeiro está no fim de `/financeiro` até a fase 5).

## Migração para React (a partir de 09/12/2026)

Objetivo: trocar a interface vanilla (`previews/controle-financeiro/app.js`) por React + TypeScript, tela por
tela, sem reescrever o domínio (`finance-domain.mjs`) nem mudar regras, persistência ou backup v5. O app antigo
e o novo convivem; cada tela migrada sai do fluxo antigo.

**Persistência:** continua `WorkspaceFinanceStore` sobre o cliente do espaço (`useWorkspaceClient()`), com estado
JSON único e `revision`. Não usa Dexie nem `ShoppingRepository`. Há uma só instância do store, dona do `FinanceController` (`src/features/finance/controller.ts`).

**Ponte (`src/features/finance/bridge.ts`):** o app antigo continua dono do estado e do mês; o React só lê.

- `FinanceApp` cria a ponte e, por montagem, um `FinanceController`; e o descarta (`dispose`) no cleanup. A rota é a única fonte da tela atual; o mês é estado do `FinanceApp`.
- **`FinanceController`** (TypeScript, sem DOM): cria o único `WorkspaceFinanceStore`, carrega (`load`, com `loadError`), grava (`transact`), restaura (`restore`, `previousBackup`), guarda o toast (`toast`, `subscribeToast`) e acompanha `client.onChange`: com qualquer `.finance-root dialog[open]` (`hasOpenDialog`) só avisa; sem diálogo, recarrega e notifica `subscribe`. O shell (`FinanceShell.tsx`) só recebe props. `dispose` cancela o ouvinte, o temporizador e as gravações que terminam depois; no StrictMode a primeira montagem é descartada antes da segunda criar o seu controlador.
- A cada mudança de `state` ou `month`, o `FinanceApp` chama `bridge.publish({ state, month })`. O snapshot é congelado e só troca
  quando `state` ou `month` mudam; sem espaço carregado, publica `null`.
- O React lê com `useSyncExternalStore(bridge.subscribe, bridge.getSnapshot)` em `FinanceApp` e passa o snapshot
  por props às telas (puras, testáveis).
- Ações vão por `bridge.commands`. As que o app antigo atende (`showCategory`, `showPending`, `reviewMonth`,
  `notify`, `restore`, `previousBackup`, `commit`) são registradas pelo `FinanceApp` com `bridge.attach`; o restante (`openEntry`, `copyEntry`,
  `newEntry`, `openFixed`, `newFixed`, `payFixed`, `openCatalog`, `catalogSaved`) é do React e a ponte atende sozinha.
  As telas nunca recebem o store nem variáveis da closure.
- **Escrita:** a tela chama `commands.commit(change, mensagem)`, que roda `controller.transact`: o mesmo
  `store.commit` (valida, confere `revision`, grava e sincroniza), o redesenho e o aviso. A função `change` usa as
  regras do domínio (ex.: `saveBudget`) e valida a entrada antes de chamar `commit`. Erros voltam como rejeição.
  Formulários de telas migradas usam `FinanceDialog` (mesma estrutura e classes dos diálogos do app antigo; sem
  `onSave` vira um diálogo informativo, como o histórico de aportes). Campos obrigatórios vazios mostram "Confira: ..."
  e levam o foco ao primeiro. Com um `FinanceDialog` aberto, o controlador não recarrega o estado por alterações
  concorrentes (só avisa), para o store acusar conflito ao salvar em vez de sobrescrever.
- **Botão da barra:** "Nova meta" (e os demais "Novo ...") é do `FinanceShell`. O `FinanceApp` chama
  `bridge.requestNew()` (Metas), `requestFixed` (Contas fixas) ou `requestEntry({ kind: 'new' })` (lançamento), e a
  tela ou o diálogo se inscreve (`onNew`, `onFixed`, `onEntry`).
- **Diálogos de contas fixas:** são do React e ficam sempre montados (`FixedDialogs.tsx`, dentro de `.finance-root`,
  fora do contêiner que o app antigo esconde), porque várias telas os abrem: Resumo e Análises pelos comandos
  `payFixed`/`openFixed`/`newFixed`, e o menu das linhas em Lançamentos pelos mesmos comandos. O pedido leva o mês
  da tela no momento do clique. A ponte atende esses pedidos sozinha (`bridge.onFixed`); o app antigo não participa.
- **Cadastros (categorias e formas de pagamento):** `CatalogDialog.tsx`, sempre montado, abre por cima do que
  estiver aberto (`id="catalog-dialog"`, as regras de CSS antigas valem). Quem o abre: o menu "Mais do Financeiro" e a
  gaveta (`?cadastro=`), o formulário de conta fixa (`openCatalog`) e o atalho "Editar" do formulário antigo de
  lançamento. Ao salvar, `catalogSaved(kind, id)` avisa os formulários do React (`onCatalogSaved`), que escolhem o
  item novo; as opções vêm do estado e acompanham qualquer alteração. Não há exclusão, só arquivar e reativar.
- **Lançamentos:** `TransactionsScreen.tsx` (lista) e `EntryDialog.tsx` (formulário, sempre montado como os demais
  diálogos, `id="entry-dialog"`). O mês continua na barra do app antigo e chega pelo snapshot. Os **filtros** vivem
  na ponte (`getFilters`/`setFilters`/`subscribeFilters`, lidos com `useSyncExternalStore`): os atalhos do Resumo e das
  Análises (`showCategory`, `showPending`, `reviewMonth`) os definem no `FinanceApp` antes de abrir a lista, e eles
  sobrevivem à troca de tela, como antes. `setFilters` substitui tudo: o que não for informado volta a "todos".
  O formulário usa estado controlado (tipo, categoria, forma, "pago", parcelas) e as funções do domínio
  (`saveLedgerEntry`, `stopSeries`, `deleteLedgerEntry`, `paidCopy`, `seriesPreview`); o id nasce com o diálogo, então
  tentar de novo depois de uma falha não duplica. O CSS do formulário (`#financial-dialog`/`#financial-form`) foi
  estendido a `#entry-dialog` (cada regra ganhou o seletor novo; nada foi apagado). `FinanceDialog` aceita `kind`
  (`data-kind` do formulário). O `#financial-dialog` do app antigo foi removido com o Backup.
- **Backup:** `FinanceBackup.tsx` (painel abaixo de qualquer tela, no lugar do antigo `partials/finance-backup.html`).
  Exporta o estado do snapshot com `createBackup` (formato v1, sem alteração) e restaura em dois passos: lê o arquivo
  (recusa acima de 5 MB) e o valida com `readBackup` (JSON, `app`, `formatVersion`, referências, ids e cores; as
  notas de conversão de cartão antigo aparecem na confirmação), e só depois do diálogo (`FinanceDialog`) chama
  `commands.restore`. O store continua único e é o do `app.js`: `restore` roda `store.restore` (guarda a cópia anterior
  em `workspaceMeta` e confere a `revision`) e `previousBackup` lê essa cópia. Com o diálogo aberto o `app.js` não recarrega
  o estado, então uma alteração de outro aparelho vira conflito ao confirmar, nunca sobrescrita em silêncio. O
  `#financial-dialog` do app antigo foi removido.
- **Linha de lançamento:** `TransactionRow.tsx` é a linha do app antigo; o menu "Mais ações" recebe os itens por
  `actions` (conta fixa: Pagar e Detalhes; avulso: Editar, Copiar e Excluir) e `grouped` omite a data dentro de um
  grupo por dia.

**Renderização:** as telas em `reactViews` (`finance-navigation.mjs`) são desenhadas por portal em
`#finance-react-screen`, contêiner que o app antigo nunca escreve. Ao entrar numa delas, o `render()` antigo
esconde e esvazia o `#content` e não roda construtores nem handlers dessas telas. Tela de React que precisa de
formulário ou diálogo usa `FinanceDialog` (nunca o `#financial-dialog` antigo).

**Telas migradas**

| Tela         | Rota                                             | Arquivo                                                |
| ------------ | ------------------------------------------------ | ------------------------------------------------------ |
| Resumo       | `/financeiro`                                    | `src/features/finance/screens/OverviewScreen.tsx`      |
| Orçamento    | `/financeiro/planning/budget`                    | `src/features/finance/screens/BudgetScreen.tsx`        |
| Metas        | `/financeiro/planning/goals`                     | `src/features/finance/screens/GoalsScreen.tsx`         |
| Contas fixas | `/financeiro/planning/fixed`                     | `src/features/finance/screens/FixedAccountsScreen.tsx` |
| Contas       | `/financeiro/more/wallets`                       | `src/features/finance/screens/WalletsScreen.tsx`       |
| Cadastros    | menu "Mais", gaveta (`?cadastro=`) e formulários | `src/features/finance/screens/CatalogDialog.tsx`       |
| Lançamentos  | `/financeiro/transactions`                       | `src/features/finance/screens/TransactionsScreen.tsx`  |
| Análises     | `/financeiro/analysis`                           | `src/features/finance/screens/AnalysisScreen.tsx`      |
| Patrimônio   | `/financeiro/more/wealth`                        | `src/features/finance/screens/WealthScreen.tsx`        |

Todas as telas e o shell (barra, abas, título, mês, esqueleto, tela de erro e toast, em `FinanceShell.tsx`) estão em
React. O `app.js`, os `partials/` e o `ui.mjs` foram removidos; o store único é do `FinanceController`.
O painel "Orçamento mensal" é um só (`MonthlyBudget.tsx`), usado no Resumo e no Orçamento, a partir de `overviewData`. Valores são centavos inteiros
(`cents()` do domínio, a partir de texto); o Financeiro não usa big.js, que é das Compras.

**Contas (carteiras):** só existe o que o domínio tem. Cada conta tem nome, saldo inicial (pode ser negativo, em
centavos), data do saldo inicial e situação; não há tipo de conta, exclusão (só arquivar e reativar, sem confirmação)
nem filtros. O saldo de hoje vem de `walletBalance` (saldo inicial + lançamentos pagos com a conta + pagamentos de
contas fixas com a conta + transferências). Transferências exigem duas contas ativas e a lista mostra as 20 mais
recentes, com "Desfazer" (com confirmação). O domínio recusa mudar o saldo inicial de uma conta que já tem
movimentos. Arquivar e desfazer transferência são alterações diretas do estado (não há função no domínio), feitas
pelo mesmo `commit`. O seletor de mês e o botão "Novo ..." da barra são do shell; esta tela os esconde.

**Legado que permanece (decidido na limpeza de 10/12/2026):**

- Nenhum: o `app.js`, os `partials/` e o `ui.mjs` saíram na migração do shell (etapa 2). Os menus de linha (`.row-menu`) fecham ao clicar fora e com Esc por ouvintes do `FinanceApp`.
- `finance-store.mjs` (store em `localStorage`) e `migrateV1` não têm consumidor em produção, mas os testes de
  `finance-domain.test.mjs` e `finance-improvements.test.mjs` dependem deles. Remover os dois junto com esses testes
  é uma decisão à parte.
- Seletores `.area-finance`, `.area-settings` e `.area-shared` no CSS: `tools/scope-finance-css.mjs` os reescreve em
  tempo de build, então não são código morto e a poda de CSS os preservou. O CSS segue com regras duplicadas entre
  `ui.css`, `finance.css` e `styles.css`; unificá-las exige conferência visual e não foi feita.
- Removido: o ouvinte de `storage` e o de `[data-close]`, os ícones sem uso de `ui.mjs`, a referência ao
  `#financial-dialog` no `CatalogDialog` e cerca de 800 linhas de CSS sem consumidor (regras cujos seletores citam
  classes ou ids que nenhum fonte usa mais). Verificação: o estilo computado de 25 telas e diálogos, em 280, 390 e
  844 px, ficou idêntico antes e depois.

**Tipos:** `finance-domain.d.mts` e `finance-navigation.d.mts` declaram só o que as telas usam. Ao migrar uma tela,
acrescente ali as funções que ela importar.

**Bundle (com espaços ligados, como em produção):** chunk inicial 224,9 KiB (inalterado). Total: 286,9 KiB antes das
telas, 288,4 com Análises e Patrimônio, 289,4 com o Resumo, 289,9 com o Orçamento, 290,6 com as Metas, 292,5 com as Contas fixas 292,5 com as Contas, 292,6 com os Cadastros 291,1 com Lançamentos, 290,8 com o Backup e 290,2 depois da limpeza do CSS e do `app.js` (o `app.js` antigo encolheu mais do que o chunk novo cresceu). O inicial subiu 0,1 (225,0). O build local sem espaços não inclui `FinanceApp`: meça com `VITE_WORKSPACES=1` e `VITE_WORKSPACE_PUBLIC_JWK`.

**Pendências:** o `e2e-hosted` não foi rodado.

## Avaliação final da arquitetura (10/12/2026)

**Estado.** Todas as telas são React + TypeScript. Do legado resta o controlador `app.js` (256 linhas) e o shell em
HTML (`partials/`, `ui.mjs`, `finance-navigation.mjs`), cerca de 6 KiB gzip dentro do chunk lazy do Financeiro
(23 KiB gzip). O chunk inicial (225,0 KiB) não depende deles.

**Responsabilidades do `app.js`.** (1) Dono do único `WorkspaceFinanceStore`: abre o cliente, carrega, grava
(`transact`), restaura e lê a cópia anterior. (2) Guarda de concorrência no `onChange` do cliente. (3) Estado da tela
atual e do mês, e o redesenho do shell (título, subtítulo, mês, abas, botão "Novo ..."). (4) `toast`. (5) Tela de erro
de leitura e recuperação (`download-preserved`, `retry-load`). (6) Esqueleto de carga, com espera mínima de 600 ms.
(7) Atalhos para Lançamentos (`showCategory`, `showPending`, `reviewMonth`). (8) Fechar `.row-menu` ao clicar fora e
com Esc.

**O que impede remover o `app.js`.** Nada técnico: é só o shell que ainda não foi escrito em React. As telas já
recebem `snapshot` e `commands` por props, e a ponte é a única fronteira.

**Problemas reais encontrados.**

- **Três fontes de verdade para a tela atual** (a rota, `view` no `app.js` e `viewRef` em `FinanceApp`), sincronizadas
  por dois eventos de `window` (`vertice:finance-navigate` e `vertice:finance-view`) e pela flag `mounted`.
- **`FinanceApp` e o `app.js` disputam DOM:** o HTML dos partials entra por `dangerouslySetInnerHTML` e o `#new-entry`
  é movido com `append` entre dois contêineres, fora do controle do React.
- **Espera artificial de 600 ms** no esqueleto em toda abertura do Financeiro, inclusive offline e com cache.
- **Código morto que se mantinha vivo:** `app-loading.mjs`, o `#menu-toggle`, `.area-strip`, `html[data-app-loading]`,
  `[data-workspace-*]` e todo o `workspace-*` do CSS não tinham elemento nem atributo correspondente no app principal.
  Foram removidos em 10/12/2026.
- **A guarda de concorrência dependia de ids** (`#catalog-dialog`, `#entry-dialog`, `#finance-react-dialog`): um diálogo
  novo, sem o id na lista, perderia a proteção em silêncio. Agora vale qualquer `.finance-root dialog[open]`.
- `app.js` não tem tipos nem testes próprios: só é exercitado pelos testes de integração de `FinanceApp`
  (60 referências a ids do shell antigo).

**Vale migrar o shell?** Sim, mas é manutenção, não funcionalidade: a mudança visível ao usuário seria, no máximo, tirar
a espera de 600 ms. Não reduz linhas (o `app.js` e os partials, hoje ~6 KiB gzip, viram componentes e um controlador
tipado de tamanho parecido): troca script de DOM sem tipos por código tipado e testável, e elimina os eventos de
`window`, os ids da guarda e o `LegacyCommands`/`attach`. Bundle: inicial inalterado; o chunk lazy deve ficar entre
−1 e +1,5 KiB gzip.

**Riscos.** Inicialização (StrictMode monta duas vezes e o `abort` precisa continuar valendo), guarda de concorrência
com diálogo aberto, restauração de backup e o `onChange` do cliente (sincronização). Offline não muda: o cliente e o
store são os mesmos. Mitigação: manter ids e classes do shell (o CSS não muda) e rodar a comparação de estilo
computado de 25 telas e diálogos usada na limpeza.

**Etapas propostas (cada uma com testes e a comparação de estilo):**

1. `FinanceController` em TypeScript, com o que hoje é o miolo do `app.js` (store, `transact`, `onChange`, restore,
   toast, erro), testado sem DOM. `FinanceApp` o usa no lugar de `mountFinance`; a ponte mantém a forma atual.
2. Shell em componentes (`FinanceHeader`, abas, `PlanningTabs`, esqueleto, erro, toast) com os mesmos ids e classes; a
   rota vira a única fonte da tela atual; saem os eventos de `window`, `reactViews` e `hydrateIcons`.
3. Apagar `app.js`, `partials/`, `ui.mjs` e `LegacyCommands`/`attach`; migrar os testes que consultam ids do shell.
4. Opcional e separado: CSS duplicado.

**Legado restante, avaliado à parte.**

- `finance-store.mjs` e `migrateV1`: sem consumidor em produção (`local-import.mjs` só importa Compras), mas os testes
  de `finance-domain.test.mjs` e `finance-improvements.test.mjs` os exercitam. Manter até o titular confirmar que nenhum
  dado da preview antiga (`vertice-finance-preview-v2` no `localStorage`) precisa ser importado; depois, remover os dois
  com esses testes.
- CSS: 721 regras, 118 seletores definidos mais de uma vez (102 entre arquivos), só 10 com declarações idênticas. São
  sobreposições de redesenhos, não cópias: unificar muda a cascata e só é seguro com a comparação de estilo computado.
- `scope-finance-css`: necessário enquanto o CSS estiver em arquivos globais; cai se o CSS passar a ser escrito já
  com `@scope`.
- Partials: os três têm consumidor até o passo 2 acima.

## Pontos abertos

1. **Limite de 250 KiB gzip de JS (medido em 06/12/2026).** Base 233,1; com espaços 247,5; com o
   Financeiro (~28 KiB a mais) ~275. O limite é do repositório (`tools/check-size.mjs`), não da
   plataforma. Aplicado: chunk inicial até 250 KiB e total até 325 KiB (elevados em 08/12/2026 para integrar espaços e Financeiro) (`tools/check-size.mjs`). O principal está em 233 KiB. O `workspaces.js` da
   preview pesa ~155 KiB gzip. Mesmo com sobreposição do cliente Supabase, vai estourar.
   Medir na fase 2. Opções: elevar o limite só para chunks lazy do Financeiro, ou
   carregar espaços e Financeiro sob demanda.
2. **Banco.** 3 migrações pendentes (`20261129120000`, `20261202120000`,
   `20261202130000`) e deploy da Edge Function `workspaces`. Só com autorização.
3. **Cakto e licença.** Conferir que `own_license` no servidor cobre todos os estados
   (reembolso, revogação) antes de abrir o Financeiro a clientes. Com 7 dias offline, uma
   revogação só vale no aparelho depois de reconectar.
4. **Offline de verdade.** Garantir que o shell, os chunks lazy e o cache de espaços
   abrem sem rede após o primeiro acesso (service worker precisa pré-cachear o Financeiro).
   Conferido em 07/12/2026: com `VITE_WORKSPACES=1` o build pré-cacheia `FinanceApp`, o CSS e
   `finance-domain` (o glob do Workbox cobre todos os chunks). Falta testar offline num
   navegador real, com login, no piloto.
   Fase 5 feita (5a–5e + lease/acesso): textos, migração do legado, backup completo, check de
   layout (`npm run test:e2e:workspace`) e aviso de acesso a validar com saída para o espaço pessoal.

5. **Convidado sem licença (decidido em 07/12/2026, feito na fase 5g).** O convidado não precisa
   de licença, mas só aceita o convite com o e-mail Google a que ele foi enviado (o servidor
   já exige: `wrong_account`). Sem licença e sem espaço, o app mostra só a tela do convite
   (`inviteOnly`); depois de aceitar, abre só o espaço compartilhado, nunca o pessoal. Quem
   limita a escrita é a licença do titular (já era assim no servidor, sem migração nova).
   Limites: o convidado precisa de internet para abrir o app (não há lease de acesso próprio;
   o espaço aberto continua offline pelo prazo de 24 h do compartilhado). A validade offline
   do titular segue em 7 dias (mantida por decisão do titular).

## Fora de escopo

Não mexer em `marketing/`, nas regras de licença e Cakto, nem no projeto Pages
`vertice-kit`. Não fazer deploy nem alterar configuração de Pages sem pedido explícito.

## Migração do shell (etapa 2)

`FinanceShell.tsx` desenha as abas, o título, o mês, o botão "Novo ...", o esqueleto de carga e a tela de erro com os
mesmos ids e classes do HTML antigo (o estilo computado de 25 telas e diálogos, em 280, 390 e 844 px, ficou idêntico).
O `FinanceApp` cria o controlador no efeito (imports dinâmicos, com `dispose` no cleanup), registra os comandos na
ponte, publica o snapshot e guarda o mês. Mudanças: a espera mínima de 600 ms do esqueleto acabou, e a tela vem só da
rota (sem os eventos `vertice:finance-navigate` e `vertice:finance-view`).
