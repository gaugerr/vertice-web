import { useMemo, useSyncExternalStore } from 'react';
import {
  monthlyRows,
  overviewData,
  summaryTotals,
  type FinanceRow,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { deleteLedgerEntry } from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { dayLabel } from '../../../../previews/controle-financeiro/presentation.mjs';
import { errorMessage } from '../../../shared/lib/errors';
import type { FinanceBridge, FinanceCommands, TransactionFilters } from '../bridge';
import { money, monthName } from './format';
import { Icon, Panel } from './Panel';
import { TransactionRow } from './TransactionRow';

type Bridge = Pick<FinanceBridge, 'getFilters' | 'setFilters' | 'subscribeFilters' | 'commands'>;
type Show =
  | 'all'
  | 'expense-pending'
  | 'expense'
  | 'income'
  | 'pending'
  | 'paid'
  | 'entry'
  | 'fixed';

// Busca sem acento e sem diferenciar maiúsculas (como no app antigo).
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR');
const OTHERS = '__overview_others__';

// Um seletor "Mostrar" cobre Tipo, Situação e Origem; cada escolha limpa os outros três campos.
// "Despesas pendentes" só aparece quando um atalho (análise ou revisão do mês) já a aplicou.
function showValue(f: TransactionFilters): string {
  if (f.type === 'expense' && f.status === 'pending') return 'expense-pending';
  return [f.type, f.status, f.source].find((v) => v !== 'all') ?? 'all';
}
function withShow(f: TransactionFilters, value: Show): TransactionFilters {
  const next = { ...f, type: 'all', status: 'all', source: 'all' };
  if (value === 'expense-pending') return { ...next, type: 'expense', status: 'pending' };
  if (value === 'expense' || value === 'income') return { ...next, type: value };
  if (value === 'pending' || value === 'paid') return { ...next, status: value };
  if (value === 'entry' || value === 'fixed') return { ...next, source: value };
  return next;
}

async function remove(row: FinanceRow, commands: FinanceCommands) {
  if (!confirm(`Excluir o lançamento “${row.name}”? Essa ação não pode ser desfeita.`)) return;
  try {
    await commands.commit((s) => deleteLedgerEntry(s, row.id), 'Lançamento excluído.');
  } catch (error) {
    commands.notify(errorMessage(error));
  }
}

export function TransactionsScreen({
  snapshot,
  todayIso,
  bridge,
}: {
  snapshot: { state: Parameters<typeof monthlyRows>[0]; month: string };
  todayIso: string;
  bridge: Bridge;
}) {
  const { state, month } = snapshot;
  const { commands } = bridge;
  const filters = useSyncExternalStore(bridge.subscribeFilters, bridge.getFilters);
  const all = useMemo(() => monthlyRows(state, month), [state, month]);
  const others = useMemo(
    () => (filters.category === OTHERS ? overviewData(state, month).otherIds : []),
    [filters.category, state, month],
  );
  const list = useMemo(() => {
    const query = plain(filters.query);
    return all.filter(
      (e) =>
        (filters.type === 'all' || e.type === filters.type) &&
        (filters.category === 'all' ||
          (filters.category === OTHERS
            ? others.includes(e.categoryId)
            : e.categoryId === filters.category)) &&
        (filters.method === 'all' ||
          (filters.method === 'none'
            ? !e.paymentMethodId
            : e.paymentMethodId === filters.method)) &&
        (filters.status === 'all' || (filters.status === 'paid' ? e.paid : !e.paid)) &&
        (filters.source === 'all' || e.source === filters.source) &&
        plain([e.name, e.observation].join(' ')).includes(query),
    );
  }, [all, filters, others]);
  const active = Object.entries(filters).some(([key, value]) =>
    key === 'query' ? value.trim() : value !== 'all',
  );
  const set = (patch: Partial<TransactionFilters>) => bridge.setFilters({ ...filters, ...patch });
  const shown = showValue(filters);
  const days = useMemo(() => {
    const groups: { date: string; rows: FinanceRow[] }[] = [];
    // A lista já vem em ordem de data.
    for (const e of list) {
      if (groups.at(-1)?.date === e.date) groups.at(-1)!.rows.push(e);
      else groups.push({ date: e.date, rows: [e] });
    }
    return groups;
  }, [list]);
  const totals = active ? summaryTotals(state, month, list) : null;
  const option = (value: string, label: string, archived = false) => (
    <option key={value} value={value}>
      {label}
      {archived ? ' (arquivada)' : ''}
    </option>
  );
  return (
    <>
      <div id="transaction-indicators" aria-label="Indicadores dos lançamentos filtrados">
        {totals && (
          <section className="compact-summary" aria-label="Totais dos lançamentos listados">
            <p>
              <span>Receitas</span>
              <strong className="green">{money(totals.income)}</strong>
            </p>
            <p>
              <span>Despesas</span>
              <strong className="pink">{money(totals.operatingExpense)}</strong>
            </p>
            <p>
              <span>Lançamentos</span>
              <strong>{list.length}</strong>
            </p>
          </section>
        )}
      </div>
      <Panel title={`Lançamentos de ${monthName(month).toLowerCase()}`}>
        <div className="filter-toolbar">
          <label className="search-field">
            <Icon name="search" />
            <input
              type="search"
              value={filters.query}
              aria-label="Buscar lançamento"
              placeholder="Buscar lançamento…"
              onChange={(event) => set({ query: event.target.value })}
            />
          </label>
          {active && (
            <button type="button" className="text-button" onClick={() => bridge.setFilters({})}>
              Limpar
            </button>
          )}
        </div>
        <div className="filters financial-filters">
          <label>
            Mostrar
            <select
              value={shown}
              onChange={(event) => bridge.setFilters(withShow(filters, event.target.value as Show))}
            >
              <option value="all">Todos</option>
              {shown === 'expense-pending' && option('expense-pending', 'Despesas pendentes')}
              <optgroup label="Tipo">
                {option('expense', 'Despesas')}
                {option('income', 'Receitas')}
              </optgroup>
              <optgroup label="Situação">
                {option('pending', 'Pendentes')}
                {option('paid', 'Pagos / Recebidos')}
              </optgroup>
              <optgroup label="Origem">
                {option('entry', 'Avulsos')}
                {option('fixed', 'Contas fixas')}
              </optgroup>
            </select>
          </label>
          <label>
            Categoria
            <select
              value={filters.category}
              onChange={(event) => set({ category: event.target.value })}
            >
              {option('all', 'Todas')}
              {filters.category === OTHERS && option(OTHERS, 'Outros (agrupados)')}
              {state.categories.map((c) => option(c.id, c.name, !c.active))}
            </select>
          </label>
          <label>
            Pagamento
            <select
              value={filters.method}
              onChange={(event) => set({ method: event.target.value })}
            >
              {option('all', 'Todas as formas')}
              {option('none', 'Não informado')}
              {state.methods.map((m) => option(m.id, m.name, m.active === false))}
            </select>
          </label>
        </div>
        <div id="transaction-list">
          {list.length ? (
            days.map((day) => (
              <div className="day-group" key={day.date}>
                <h3 className="day-heading">{dayLabel(day.date, todayIso)}</h3>
                {day.rows.map((e) => (
                  <TransactionRow
                    key={e.id}
                    row={e}
                    state={state}
                    grouped
                    actions={
                      e.source === 'fixed' ? (
                        <>
                          {!e.paid && e.accountId && (
                            <button type="button" onClick={() => commands.payFixed(e.accountId!)}>
                              <Icon name="check" />
                              Pagar
                            </button>
                          )}
                          {e.accountId && (
                            <button type="button" onClick={() => commands.openFixed(e.accountId!)}>
                              <Icon name="search" />
                              Detalhes
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button type="button" onClick={() => commands.openEntry(e.id)}>
                            <Icon name="edit" />
                            Editar
                          </button>
                          <button type="button" onClick={() => commands.copyEntry(e.id)}>
                            <Icon name="copy" />
                            Copiar
                          </button>
                          <button
                            type="button"
                            className="danger-action"
                            onClick={() => void remove(e, commands)}
                          >
                            <Icon name="trash" />
                            Excluir
                          </button>
                        </>
                      )
                    }
                  />
                ))}
              </div>
            ))
          ) : active || all.length ? (
            <div className="empty">
              Nenhum lançamento com esses filtros. Ajuste a busca ou use Limpar.
            </div>
          ) : (
            <div className="empty">
              <p>Nenhum lançamento em {monthName(month).toLowerCase()}.</p>
              <button type="button" className="text-button" onClick={commands.newEntry}>
                <Icon name="plus" /> Novo lançamento
              </button>
            </div>
          )}
        </div>
      </Panel>
    </>
  );
}
