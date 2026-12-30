# Financeiro

- `pages/`, `screens/`, `components/`: telas React. `controller.ts`: estado único; `bridge.ts`: ligação com os espaços.
- `domain/`: regras em `.mjs` com tipos `.d.mts`, sem React. Também usadas por `shared/workspaces`.
  Testes com `node:test`: `npm test` os roda depois do Vitest.
- `styles/finance.css`: todo o CSS do Financeiro, isolado em `.finance-root` por `@scope`. Altere a regra
  existente do seletor em vez de acrescentar outra no fim.

`finance-store.mjs` (localStorage) e `migrateV1` não têm consumidor em produção, só testes.

## Regras a preservar

- Valores em centavos inteiros. Categorias e pagamentos usam IDs estáveis; arquivar impede novos
  usos e mantém o histórico. Não inferir categorias ou pagamentos ausentes em dados antigos.
- Contas fixas são versões mensais, com uma ocorrência por conta e competência; não somar o
  cadastro aos lançamentos. Pagamento conta na competência e preserva data e valor reais.
- Pagamento parcial: totais confirmados usam `paidAmount`; orçamento usa `amount`. Novos
  pagamentos acumulam, correção altera o total, desconto exige quitação explícita e pagamentos
  legados sem `settled` continuam quitados. Reajuste não muda competência já paga em parte.
- Limites por mês em `monthlyBudgets`, com fallback em `budgets`; alterar ou copiar um mês não
  reescreve os outros. Zero é um limite; vazio é sem limite.
- Metas têm saldo inicial e aportes com ID e data; não criam lançamentos.
- Saldo inicial não é receita e transferências não entram no resultado. Registros novos usam
  `ledger_version: 2`. Não há cartões nem faturas; `dropLegacyCards` converte backups antigos sem
  perder valores. A migração `20261127000000_remove_finance_cards_and_invoices` já foi aplicada.
- `summaryTotals`: o resultado antes de guardar exclui Reserva e Investimentos das despesas; o
  restante desconta a reserva uma única vez. Preservar os totais legados e o protocolo.
- Backup financeiro não inclui Compras: validar antes de confirmar, guardar cópia anterior e não
  alterar dados em erro ou cancelamento.
- Não renomear identificadores de armazenamento (`vertice-finance-preview-*`) nem apagar os dados
  antigos.
