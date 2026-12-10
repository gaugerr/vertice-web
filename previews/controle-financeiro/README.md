> **Preview desligada em 07/12/2026.** Este diretório guarda o domínio do Financeiro, o CSS e os tipos. As telas, o shell e o controlador (store único) são React em `src/features/finance/` (ver
> `docs/INTEGRACAO-FINANCEIRO.md`) e o app principal as monta em `src/features/finance/pages/FinanceApp.tsx`.
> Casca, iframe de compras, build e checks de navegador da preview estão no histórico (commit `98db566`).
> Trechos abaixo que citam `shell.js`, `shopping.tsx`, `build.mjs` ou o projeto Pages descrevem a preview antiga.

# Vértice — Preview de Compras e Financeiro

> **Estado atual e retomada por IA (09/11/2026):** leia [AI-HANDOFF](../../docs/AI-HANDOFF.md).
> App oficial, demonstração local e preview conectada são ambientes distintos.
> Resultados e instruções anteriores abaixo devem ser interpretados no contexto do ambiente e da data; o handoff registra as pendências atuais.

Preview fixo: https://preview-controle-financeiro.vertice-financeiro-preview.pages.dev

## Espaço compartilhado — demonstração e homologação

O seletor na gaveta separa Meu espaço do espaço compartilhado. A tela "Espaço compartilhado",
acessível pela gaveta de Compras e de Financeiro, reúne convites, participantes e a cópia dos
dados pessoais. O titular pode criar o espaço, escolher o que levar dos dados pessoais, gerar um
convite e remover o participante. Os perfis de demonstração permitem testar titular e parceiro em duas
abas do mesmo navegador. Não há convite real nem compartilhamento entre aparelhos
na demonstração principal.

Dados, rascunhos, fila de envio e backups ficam separados por usuário e espaço.
Alterações offline são preservadas, conflitos exigem revisão e remoção bloqueia
novos envios. Os dados antigos da preview são conservados e importados apenas no
espaço pessoal fictício do titular. As regras financeiras existentes são mantidas.

A entrada `/staging/` usa Google e o banco Vértice existente, somente no endereço
estável autorizado. A demonstração principal permanece local. Documentação e testes completos:
[Espaços pessoais e compartilhados](../../shared/workspaces/README.md).

Menu ☰ troca entre Compras, Financeiro, Espaço compartilhado e Configurações (backup e sair da conta). As abas inferiores Resumo,
Lançamentos, Contas Fixas, Orçamento e Metas aparecem somente no Financeiro, no celular e no desktop.
A última área é lembrada; o primeiro acesso abre Compras. Voltar/avançar respeita a navegação.

As telas reais de compras são reutilizadas, com dados separados por ambiente/usuário/espaço. A interface oficial permanece
inalterada. O formulário de preço também preserva o Enter digitado durante uma
marcação em andamento. O painel de compras permanece
montado durante a troca de área para preservar rascunhos. Nenhuma transferência automática de dados entre as áreas.

## Base financeira provisória

- Categorias de receitas/despesas e formas de pagamento editáveis em Configurações e nos formulários. Arquivar impede novos usos e mantém registros existentes.
- Lançamentos com categoria, pagamento, observação e filtros por categoria, pagamento, situação, origem e tipo.
- Contas fixas mensais com início/fim, vencimento, reajustes por competência e ajuste de valor somente no mês selecionado. Dias 29–31 são limitados ao último dia do mês quando necessário.
- Pagamento registra data real e valor efetivo. É possível corrigir ou desfazer; o histórico pago preserva os dados da época. Um pagamento de novembro realizado em dezembro continua nos indicadores de novembro.
- Resumo, lançamentos e orçamento usam as mesmas ocorrências mensais para evitar contagem duplicada. O saldo do resumo é da competência, sem representar um saldo bancário.

Os cadastros, regras e armazenamento estão separados em `finance-domain.mjs`,
`finance-store.mjs`, `finance-backup.mjs` e `src/features/finance/controller.ts` para facilitar alterações futuras.
Não há cartões nem faturas. Parcelas e repetições mensais são geradas como lançamentos comuns.

## Melhorias com uso simples

- Resumo mostra pendências de meses anteriores em um bloco expansível. O restante de pagamentos parciais é preservado; abrir o mês original permite pagar a obrigação sem duplicá-la no mês atual.
- Comparação no Resumo mostra entradas recebidas, saídas pagas e resultado versus o mês anterior. Não calcula variações percentuais quando falta uma base; avisa que meses em andamento podem estar incompletos.
- Limites são por competência em `monthlyBudgets`. Até personalizar um mês, os limites anteriores de `budgets` continuam como base. Alterações e cópia do mês anterior criam um retrato independente e não alteram o histórico. Campo vazio remove um limite somente daquele mês.
- Metas podem ser criadas, editadas e excluídas. Aportes têm IDs próprios e datas, com correção e exclusão. O valor legado vira saldo inicial do histórico ao registrar o primeiro aporte; não são inventadas datas de aportes antigos. O seletor de mês fica oculto em Metas, pois o progresso é global.
- Backup financeiro em Configurações exporta JSON com identificação e versão. Importação limita a 5 MB, valida referências e totais, mostra uma prévia e pede confirmação. Não faz mesclagem nem altera Compras. A cópia anterior é guardada em `vertice-finance-preview-before-restore` e pode ser baixada. Se a cópia ou gravação falhar, o financeiro atual é preservado.

As regras permanecem independentes do navegador; o armazenamento fica em `FinanceStore`.
IDs e datas dos registros são preservados na restauração. A futura conexão ao banco
deve tratar a propriedade por usuário, autorização no servidor, sincronização e migração
dos dados locais. A preview não cria contas nem simula proteção por usuário.

## Dados locais e migração

Orçamento aceita limite zero; deixar o campo vazio remove o limite. Ao editar um
lançamento antigo sem forma de pagamento, é possível preservar “Não informado”.
Novos lançamentos e cópias continuam exigindo uma forma válida.

Contas fixas aceitam pagamentos parciais: o total pago entra nas saídas confirmadas,
o restante fica pendente e o valor completo permanece no orçamento. Novos pagamentos
somam ao total da competência. O histórico registra cada pagamento e as diferenças
de correções; corrigir altera o total acumulado. “Desfazer” remove todos os pagamentos
da competência. O botão rápido quita o restante; “Pagar outro valor” abre o formulário
com valor e data. Quitação abaixo do previsto exige marcar “Dispensar a diferença restante”. Pagamentos antigos sem essa informação preservam a quitação anterior.
Reajustes não mudam o valor de uma competência que já recebeu pagamento parcial.

Financeiro salva em `vertice-finance-preview-v2`, com revisão para detectar alterações
em outra aba. A migração preserva `vertice-finance-preview-v1` e uma cópia literal em
`vertice-finance-preview-v1-backup`. Categorias genéricas antigas são mantidas como
legado, pagamentos antigos ficam “Não informado” e nenhum avulso vira recorrência
automaticamente. Valores, metas, limites e situação de pagamento são conservados.

Dados ilegíveis não são apagados nem substituídos por exemplos; a tela oferece download
dos dados preservados. Uma falha ao salvar mantém o formulário e o estado anterior.
Tudo permanece apenas neste navegador/origem, sem sincronização ou banco oficial.

## Validação

Na raiz do repositório:

```sh
node --test --test-isolation=none previews/controle-financeiro/finance-domain.test.mjs previews/controle-financeiro/finance-improvements.test.mjs
node previews/controle-financeiro/build.mjs
```

Build: `node build.mjs`. Instala dependências fixadas da raiz se necessário.
Arquivos gerados em dist/ não devem ser versionados. Para testar localmente, sirva dist/
por HTTP. Contas, gráficos e metas financeiras continuam sendo protótipos locais.
